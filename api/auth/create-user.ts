/**
 * POST /api/auth/create-user
 *
 * Crée un compte de personnel à partir de l'écran Paramètres → Comptes.
 * Gère aussi la réinitialisation de mot de passe (`?action=set-password`)
 * pour rester sous la limite de fonctions serverless du plan Vercel Hobby.
 *
 * Pourquoi une fonction serveur et pas un `insert` depuis le navigateur :
 * créer un compte Supabase Auth exige la clé de service, qui n'a rien à faire
 * dans un bundle JavaScript. Et c'est cette clé qui permet de fixer le rôle
 * — un appel direct ne peut donc pas s'attribuer un rôle de direction.
 *
 * Corps : { "username": "awa", "password": "…", "role": "personnel" }
 * Pour un parent : { username, password, role: "client", firstName, lastName, phone }
 * — l'identifiant conseillé est le numéro de téléphone du parent.
 * Réinitialisation : POST /api/auth/create-user?action=set-password
 * avec { "username": "awa", "password": "…" }
 * Auto-gestion du compte : POST /api/auth/create-user?action=update-account
 * avec { currentPassword, newUsername?, newPassword? } — réservé à l'Espace ISM,
 * à la RH Dangote et à MIAM'S MARKETS AND FOOD (pour leur propre compte).
 * Gestion des comptes agents : POST /api/auth/create-user?action=list-agent-accounts
 * puis ?action=update-agent-account avec { username, newUsername?, newPassword? }.
 * La DCH gère les agents Dangote, MIAM'S gère les agents MIAM'S, dans leur entité.
 *
 * Création réservée à la Direction (admin) et au back-office MIAM'S Dangote
 * (superviseur-dangote, limité aux rôles et à l'entité de son périmètre).
 * Réinitialisation réservée aux rôles autorisés à supprimer un compte.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { adminClient, passwordAuthClient } from '../_lib/supabaseAdmin.js';
import { normalizeUsername, isValidUsername, STAFF_SIGNUP_FLAG } from '../_lib/username.js';
import { personalQrToken } from '../_lib/qrToken.js';
import { insertUserProfile, legacyPasswordHash } from '../_lib/profile.js';
import { authEmailForUser, findAuthUserByEmail } from '../_lib/parentAuth.js';
import { requireRole, callerMayCreateAgentRole, agentRolesForCaller, CREATE_USER_ROLES, DELETE_USER_ROLES, UPDATE_ACCOUNT_ROLES, isDangoteRole, type Caller } from '../_lib/session.js';
import { enforceKeyRateLimit } from '../_lib/rateLimit.js';
import {
  handlePreflight,
  methodNotAllowed,
  readJson,
  rejectForeignOrigin,
  sendError,
  sendJson,
} from '../_lib/http.js';

const VALID_ROLES = [
  'client', 'personnel', 'gestionnaire', 'admin',
  'rh', 'superviseur-dangote', 'employe-dangote',
  'agent-dangote', 'agent-miams',
] as const;
type Role = (typeof VALID_ROLES)[number];

interface CreateBody {
  username?: unknown;
  password?: unknown;
  role?: unknown;
  firstName?: unknown;
  lastName?: unknown;
  phone?: unknown;
  entiteId?: unknown;
  matricule?: unknown;
  nom?: unknown;
  prenom?: unknown;
  service?: unknown;
  currentPassword?: unknown;
  newUsername?: unknown;
  newPassword?: unknown;
}

const MIN_ACCOUNT_PASSWORD = 8;

/**
 * Auto-gestion du compte : identifiant de connexion et mot de
 * passe. Le mot de passe actuel est vérifié chez Supabase Auth avant toute
 * écriture — sans lui, un jeton volé suffirait à verrouiller le compte.
 *
 * L'identifiant est l'adresse Auth interne (`<nom>@domaine`) ET la ligne
 * `users.username` : les deux sont mises à jour, sinon la prochaine connexion
 * retrouverait un profil dont le nom ne correspond plus à l'adresse.
 */
async function updateOwnAccount(
  req: IncomingMessage,
  res: ServerResponse,
  body: CreateBody,
  caller: Caller,
): Promise<void> {
  if (rejectForeignOrigin(req, res)) return;
  if (!enforceKeyRateLimit(res, 'auth:update-account', caller.username, 8, 15 * 60_000)) return;

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const rawNewUsername = typeof body.newUsername === 'string' ? body.newUsername.trim() : '';
  const wantsPassword = newPassword.length > 0;
  const wantsUsername = rawNewUsername.length > 0;

  if (!currentPassword) {
    return sendError(res, 400, 'Saisissez votre mot de passe actuel.');
  }
  if (!wantsPassword && !wantsUsername) {
    return sendError(res, 400, 'Aucune modification demandée.');
  }

  let nextUsername = caller.username;
  if (wantsUsername) {
    nextUsername = normalizeUsername(rawNewUsername);
    if (!isValidUsername(nextUsername)) {
      return sendError(res, 400, 'Nom d’utilisateur : 3 à 24 caractères (lettres, chiffres, . _ -).');
    }
  }

  if (wantsPassword && newPassword.length < MIN_ACCOUNT_PASSWORD) {
    return sendError(res, 400, 'Mot de passe de 8 caractères minimum.');
  }

  let db;
  let verifier;
  try {
    db = adminClient();
    verifier = passwordAuthClient();
  } catch {
    return sendError(res, 503, 'Service indisponible. Réessayez.');
  }

  const { data: authData, error: authLookupError } = await db.auth.admin.getUserById(caller.userId);
  const account = authData?.user as { email?: string | null } | undefined;
  if (authLookupError || !account?.email) {
    return sendError(res, 500, 'Compte introuvable.');
  }
  const previousEmail = account.email;
  const didRename = wantsUsername && nextUsername !== caller.username;

  // Vérification du mot de passe actuel auprès du serveur Auth. Le client est
  // éphémère : la session ouverte ici ne doit jamais remplacer la clé de
  // service sur le client admin partagé.
  const check = await verifier.auth.signInWithPassword({
    email: account.email,
    password: currentPassword,
  });
  if (check.error || !check.data?.session) {
    // Comptes historiques : l'empreinte `users.password` fait encore foi tant
    // que la migration n'a pas aligné le mot de passe Auth. On l'accepte, puis
    // les écritures ci-dessous posent le nouveau mot de passe dans Auth.
    let legacyHash: string | null = null;
    const { data: profileRow, error: profileLookupError } = await db
      .from('users')
      .select('password')
      .eq('username', caller.username)
      .maybeSingle();
    if (!profileLookupError && profileRow) {
      legacyHash = String((profileRow as { password?: string | null }).password ?? '') || null;
    }
    if (!legacyHash || legacyHash !== legacyPasswordHash(currentPassword)) {
      return sendError(res, 401, 'Mot de passe actuel incorrect.');
    }
  }

  if (didRename) {
    const { data: existing, error: nameError } = await db
      .from('users')
      .select('username')
      .eq('username', nextUsername)
      .maybeSingle();
    if (nameError) return sendError(res, 500, 'Vérification de l’identifiant impossible.');
    if (existing) return sendError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');

    const alreadyInAuth = await findAuthUserByEmail(db, authEmailForUser(nextUsername));
    if (alreadyInAuth && alreadyInAuth.id !== caller.userId) {
      return sendError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');
    }

    const { error: emailError } = await db.auth.admin.updateUserById(caller.userId, {
      email: authEmailForUser(nextUsername),
      email_confirm: true,
    });
    if (emailError) {
      console.error('[update-account] échec adresse Auth', emailError.message);
      return sendError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');
    }

    const { error: profileError } = await db
      .from('users')
      .update({ username: nextUsername, qr_token: personalQrToken(nextUsername) })
      .eq('username', caller.username);
    if (profileError) {
      // Pas de compte à moitié renommé : on rétablit l'adresse Auth.
      await db.auth.admin
        .updateUserById(caller.userId, { email: previousEmail, email_confirm: true })
        .catch(() => undefined);
      console.error('[update-account] échec fiche métier', profileError.message);
      return sendError(res, 500, 'Identifiant non enregistré. Réessayez.');
    }
  }

  if (wantsPassword) {
    const { error: passwordError } = await db.auth.admin.updateUserById(caller.userId, {
      password: newPassword,
    });
    if (passwordError) {
      // Le renommage a déjà réussi : on le défait pour ne pas laisser un
      // identifiant modifié alors que l'opération est annoncée en échec.
      if (didRename) {
        const { error: rollbackError } = await db
          .from('users')
          .update({ username: caller.username, qr_token: personalQrToken(caller.username) })
          .eq('username', nextUsername);
        if (!rollbackError) {
          await db.auth.admin
            .updateUserById(caller.userId, { email: previousEmail, email_confirm: true })
            .catch(() => undefined);
        } else {
          console.error('[update-account] échec restauration identité', rollbackError.message);
        }
      }
      return sendError(res, 500, 'Modification du mot de passe impossible.');
    }
    // Schéma historique : la connexion de transition lit encore `users.password`.
    // Sur le schéma cible la colonne n'existe plus — on ignore alors l'erreur.
    const { error: legacyError } = await db
      .from('users')
      .update({ password: legacyPasswordHash(newPassword) })
      .eq('username', nextUsername);
    if (
      legacyError &&
      legacyError.code !== '42703' &&
      legacyError.code !== 'PGRST204'
    ) {
      console.warn('[update-account] empreinte historique non mise à jour', legacyError.code);
    }
  }

  return sendJson(res, 200, { ok: true, username: nextUsername });
}

type AgentRole = 'agent-dangote' | 'agent-miams';

interface AgentAccountRow {
  username: string;
  role: AgentRole;
  entite_id: string | null;
  created_at?: string | null;
  auth_id?: string | null;
}

function isAgentRole(value: unknown): value is AgentRole {
  return value === 'agent-dangote' || value === 'agent-miams';
}

function managedEntityId(caller: Caller): string {
  return (caller.entiteId ?? '').trim();
}

async function listAgentAccounts(
  req: IncomingMessage,
  res: ServerResponse,
  body: CreateBody,
  caller: Caller,
): Promise<void> {
  if (rejectForeignOrigin(req, res)) return;
  if (!enforceKeyRateLimit(res, 'auth:list-agent-accounts', caller.username, 60, 60_000)) return;

  const entiteId = managedEntityId(caller);
  if (!entiteId) return sendError(res, 400, 'Aucune entité Dangote associée à ce compte.');
  const roles = agentRolesForCaller(caller.role);
  if (roles.length === 0) return sendError(res, 403, 'Droits insuffisants pour gérer les agents.');

  let db;
  try {
    db = adminClient();
  } catch {
    return sendError(res, 503, 'Service indisponible. Réessayez.');
  }

  const { data, error } = await db
    .from('users')
    .select('username, role, entite_id, created_at')
    .eq('entite_id', entiteId)
    .in('role', roles)
    .order('username', { ascending: true });

  if (error) {
    console.error('[list-agent-accounts] lecture impossible', error.code, error.message);
    return sendError(res, 500, 'Impossible de charger les comptes agents.');
  }

  const accounts = ((data ?? []) as Array<Record<string, unknown>>)
    .filter((row) => isAgentRole(row.role))
    .map((row) => ({
      username: String(row.username ?? ''),
      role: row.role as AgentRole,
      entiteId: (row.entite_id as string | null) ?? null,
      createdAt: (row.created_at as string | null) ?? null,
    }));

  return sendJson(res, 200, { ok: true, accounts });
}

async function updateAgentAccount(
  req: IncomingMessage,
  res: ServerResponse,
  body: CreateBody,
  caller: Caller,
): Promise<void> {
  if (rejectForeignOrigin(req, res)) return;
  if (!enforceKeyRateLimit(res, 'auth:update-agent-account', caller.username, 8, 15 * 60_000)) return;

  const targetUsername = normalizeUsername(typeof body.username === 'string' ? body.username : '');
  if (!isValidUsername(targetUsername)) {
    return sendError(res, 400, 'Identifiant agent invalide.');
  }

  const rawNewUsername = typeof body.newUsername === 'string' ? body.newUsername.trim() : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const nextUsername = rawNewUsername ? normalizeUsername(rawNewUsername) : targetUsername;
  const wantsUsername = nextUsername !== targetUsername;
  const wantsPassword = newPassword.length > 0;

  if (!wantsUsername && !wantsPassword) {
    return sendError(res, 400, 'Aucune modification demandée.');
  }
  if (wantsUsername && !isValidUsername(nextUsername)) {
    return sendError(res, 400, 'Nom d’utilisateur : 3 à 24 caractères (lettres, chiffres, . _ -).');
  }
  if (wantsPassword && newPassword.length < MIN_ACCOUNT_PASSWORD) {
    return sendError(res, 400, 'Mot de passe de 8 caractères minimum.');
  }

  const entiteId = managedEntityId(caller);
  if (!entiteId) return sendError(res, 400, 'Aucune entité Dangote associée à ce compte.');

  let db;
  try {
    db = adminClient();
  } catch {
    return sendError(res, 503, 'Service indisponible. Réessayez.');
  }

  const { data: rawTarget, error: lookupError } = await db
    .from('users')
    .select('*')
    .eq('username', targetUsername)
    .maybeSingle();
  if (lookupError) {
    console.error('[update-agent-account] lecture impossible', lookupError.code, lookupError.message);
    return sendError(res, 500, 'Compte agent introuvable.');
  }
  if (!rawTarget) return sendError(res, 404, 'Compte agent introuvable.');

  const target = rawTarget as AgentAccountRow;
  if (!isAgentRole(target.role) || !agentRolesForCaller(caller.role).includes(target.role)) {
    return sendError(res, 403, 'Ce compte n’est pas dans votre périmètre.');
  }
  if (String(target.entite_id ?? '') !== entiteId) {
    return sendError(res, 403, 'Entité non autorisée.');
  }

  const currentUsername = String(target.username ?? targetUsername);
  let authUserId = typeof target.auth_id === 'string' ? target.auth_id : '';
  if (!authUserId) {
    const found = await findAuthUserByEmail(db, authEmailForUser(currentUsername));
    authUserId = found?.id ?? '';
  }
  if (!authUserId) {
    return sendError(res, 409, 'Compte d’authentification introuvable. Réinitialisez le compte.');
  }

  const previousEmail = authEmailForUser(currentUsername);

  if (wantsUsername) {
    const { data: existing, error: nameError } = await db
      .from('users')
      .select('username')
      .eq('username', nextUsername)
      .maybeSingle();
    if (nameError) return sendError(res, 500, 'Vérification de l’identifiant impossible.');
    if (existing) return sendError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');

    const alreadyInAuth = await findAuthUserByEmail(db, authEmailForUser(nextUsername));
    if (alreadyInAuth && alreadyInAuth.id !== authUserId) {
      return sendError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');
    }

    const { error: emailError } = await db.auth.admin.updateUserById(authUserId, {
      email: authEmailForUser(nextUsername),
      email_confirm: true,
    });
    if (emailError) {
      console.error('[update-agent-account] échec adresse Auth', emailError.message);
      return sendError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');
    }

    const { error: profileError } = await db
      .from('users')
      .update({ username: nextUsername, qr_token: personalQrToken(nextUsername) })
      .eq('username', currentUsername);
    if (profileError) {
      await db.auth.admin
        .updateUserById(authUserId, { email: previousEmail, email_confirm: true })
        .catch(() => undefined);
      console.error('[update-agent-account] échec fiche métier', profileError.message);
      return sendError(res, 500, 'Identifiant non enregistré. Réessayez.');
    }
  }

  if (wantsPassword) {
    const { error: passwordError } = await db.auth.admin.updateUserById(authUserId, {
      password: newPassword,
    });
    if (passwordError) {
      // Identifiant déjà renommé : on le rétablit pour que l'échec du mot de
      // passe ne laisse pas le compte dans un état intermédiaire.
      if (wantsUsername) {
        const { error: rollbackError } = await db
          .from('users')
          .update({ username: currentUsername, qr_token: personalQrToken(currentUsername) })
          .eq('username', nextUsername);
        if (!rollbackError) {
          await db.auth.admin
            .updateUserById(authUserId, { email: previousEmail, email_confirm: true })
            .catch(() => undefined);
        } else {
          console.error('[update-agent-account] échec restauration identité', rollbackError.message);
        }
      }
      return sendError(res, 500, 'Modification du mot de passe impossible.');
    }
    const { error: legacyError } = await db
      .from('users')
      .update({ password: legacyPasswordHash(newPassword) })
      .eq('username', nextUsername);
    if (
      legacyError &&
      legacyError.code !== '42703' &&
      legacyError.code !== 'PGRST204'
    ) {
      console.warn('[update-agent-account] empreinte historique non mise à jour', legacyError.code);
    }
  }

  const auditRow = await db.from('dangote_audit_log').insert({
    entite_id: entiteId,
    acteur_id: caller.userId,
    acteur_username: caller.username,
    action: 'agent.credentials.update',
    cible_type: 'users',
    cible_id: currentUsername,
    details: {
      username: nextUsername,
      identifiant_modifie: wantsUsername,
      mot_de_passe_modifie: wantsPassword,
    },
  });
  if (auditRow.error) {
    console.warn('[update-agent-account] journal non enregistré', auditRow.error.code);
  }

  return sendJson(res, 200, {
    ok: true,
    username: nextUsername,
    passwordChanged: wantsPassword,
  });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') return methodNotAllowed(req, res, ['POST']);

  // Ancienne route /api/auth/set-password : conservée pour les clients déjà
  // chargés et le rewrite Vercel qui mappe encore cette URL ici.
  const requestUrl = req.url ?? '';
  const pathname = requestUrl.split('?')[0];
  const query = new URLSearchParams(requestUrl.split('?')[1] ?? '');
  const action = query.get('action');
  const isPasswordReset = action === 'set-password' || pathname === '/api/auth/set-password';
  const isAccountUpdate = action === 'update-account';
  const isAgentAccountsList = action === 'list-agent-accounts';
  const isAgentAccountUpdate = action === 'update-agent-account';

  const caller = await requireRole(
    req,
    res,
    isAccountUpdate ? UPDATE_ACCOUNT_ROLES : isPasswordReset ? DELETE_USER_ROLES : CREATE_USER_ROLES,
  );
  if (!caller) return;

  let body: CreateBody;
  try {
    body = await readJson<CreateBody>(req);
  } catch {
    return sendError(res, 400, 'Corps JSON invalide.');
  }

  if (isAccountUpdate) {
    return updateOwnAccount(req, res, body, caller);
  }

  if (isAgentAccountsList) {
    return listAgentAccounts(req, res, body, caller);
  }

  if (isAgentAccountUpdate) {
    return updateAgentAccount(req, res, body, caller);
  }

  if (isPasswordReset) {
    const resetUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const resetPassword = typeof body.password === 'string' ? body.password : '';

    if (!resetUsername) return sendError(res, 400, 'Nom d’utilisateur obligatoire.');
    if (resetPassword.length < 8) return sendError(res, 400, 'Mot de passe de 8 caractères minimum.');

    const db = adminClient();

    const { data: profile, error: lookupError } = await db
      .from('users')
      .select('auth_id, role, entite_id')
      .eq('username', resetUsername)
      .maybeSingle();

    if (lookupError || !profile) {
      return sendError(res, 404, 'Compte introuvable.');
    }

    const target = profile as { auth_id?: string | null; role?: string | null; entite_id?: string | null };
    if (!target.role || !VALID_ROLES.includes(target.role as Role) || isDangoteRole(target.role as Role)) {
      return sendError(res, 403, 'La Direction ISM ne gère pas les comptes Dangote.');
    }
    if (!caller.entiteId || target.entite_id !== caller.entiteId) {
      return sendError(res, 403, 'Compte hors de votre entité.');
    }
    if (caller.role !== 'admin' && target.role !== 'client') {
      return sendError(res, 403, 'Seuls les comptes parents peuvent être modifiés ici.');
    }

    const authId = target.auth_id;
    if (!authId) {
      return sendError(res, 409, 'Ce compte n’est pas encore rattaché à un compte d’authentification.');
    }

    const { error } = await db.auth.admin.updateUserById(authId, { password: resetPassword });
    if (error) return sendError(res, 500, 'Réinitialisation impossible.');

    return sendJson(res, 200, { ok: true, username: resetUsername });
  }

  const username = normalizeUsername(typeof body.username === 'string' ? body.username : '');
  const password = typeof body.password === 'string' ? body.password : '';
  const role = String(body.role ?? '') as Role;
  const entiteId = typeof body.entiteId === 'string' ? body.entiteId.trim() : '';

  if (!isValidUsername(username)) {
    return sendError(res, 400, 'Nom d’utilisateur : 3 à 24 caractères (lettres, chiffres, . _ -).');
  }
  if (password.length < 8) {
    return sendError(res, 400, 'Mot de passe de 8 caractères minimum.');
  }
  if (!VALID_ROLES.includes(role)) {
    return sendError(res, 400, 'Rôle invalide.');
  }
  const targetIsDangote = isDangoteRole(role);
  if (targetIsDangote && !entiteId) {
    return sendError(res, 400, 'Entité requise pour un rôle Dangote.');
  }
  const callerEntiteId = (caller.entiteId ?? '').trim();
  if (caller.role === 'admin') {
    if (!callerEntiteId) {
      return sendError(res, 403, 'Entité de la Direction introuvable.');
    }
    if (targetIsDangote) {
      return sendError(res, 403, 'La Direction ISM ne crée pas de comptes Dangote.');
    }
    if (entiteId && entiteId !== callerEntiteId) {
      return sendError(res, 403, 'Entité non autorisée.');
    }
  }
  // Chaque espace Dangote crée uniquement son agent de terrain, dans SON
  // entité : DCH → Agent Dangote ; MIAM'S → Agent MIAM'S.
  if (caller.role === 'superviseur-dangote' || caller.role === 'rh') {
    if (!callerMayCreateAgentRole(caller.role, role)) {
      return sendError(
        res,
        403,
        caller.role === 'rh'
          ? 'La DCH crée uniquement les comptes Agent Dangote.'
          : 'MIAM\'S crée uniquement les comptes Agent MIAM\'S.',
      );
    }
    if (!caller.entiteId || caller.entiteId !== entiteId) {
      return sendError(res, 403, 'Entité non autorisée.');
    }
  }

  // Champs identité : obligatoires pour un parent, ignorés pour le personnel.
  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
  const phone = typeof body.phone === 'string' ? body.phone.replace(/\D/g, '') : '';
  const matricule = typeof body.matricule === 'string' ? body.matricule.trim() : '';
  const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
  const prenom = typeof body.prenom === 'string' ? body.prenom.trim() : '';
  const service = typeof body.service === 'string' ? body.service.trim() : '';
  if (role === 'client') {
    if (!firstName || !lastName) {
      return sendError(res, 400, 'Indiquez le nom et prénom du parent.');
    }
    if (phone && !/^[67]\d{8}$/.test(phone)) {
      return sendError(res, 400, 'Numéro invalide : format Sénégal (ex : 77 123 45 67).');
    }
  }

  // Domaine réel (celui du site) : Supabase refuse les adresses en `.local`.
  const domain = (process.env.AUTH_EMAIL_DOMAIN ?? '').trim().toLowerCase() || 'oresto-sn.com';
  const email = `${username}@${domain}`;
  const db = adminClient();

  // 1) Compte d'authentification. C'est Supabase qui hache (bcrypt, salé) :
  //    le mot de passe en clair ne quitte jamais ce runtime.
  const { data: created, error: createError } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    // Marqueur « créé par O RESTO » : il autorise le pont email → fiche
    // métier tant que la colonne `auth_id` n'existe pas en base.
    app_metadata: { oresto: STAFF_SIGNUP_FLAG },
  });
  if (createError || !created?.user) {
    // Message volontairement vague : il ne doit pas révéler quelles
    // adresses existent déjà.
    return sendError(res, 400, 'Création impossible : identifiant déjà utilisé ou invalide.');
  }

  // 2) Profil métier, rattaché à l'uuid Auth.
  const profileError = await insertUserProfile(
    db,
    {
      username,
      role,
      auth_id: created.user.id,
      qr_token: personalQrToken(username),
      entite_id: targetIsDangote ? entiteId : caller.role === 'admin' ? callerEntiteId : null,
    },
    password,
  );

  if (profileError) {
    await db.auth.admin.deleteUser(created.user.id).catch(() => undefined);
    console.error('[create-user] échec insertion profil', profileError.code, profileError.message);
    return sendError(res, 500, 'Compte d’authentification créé, mais fiche métier non enregistrée.');
  }

  if (role === 'employe-dangote' && entiteId) {
    const { error: employeError } = await db.from('dangote_employes').insert({
      entite_id: entiteId,
      // Le matricule reste l'identifiant de connexion : la fiche employé et
      // le compte Auth désignent ainsi la même personne.
      matricule: matricule || username,
      nom: nom || username,
      prenom,
      service: service || null,
      actif: true,
      qr_token: personalQrToken(username),
      user_id: created.user.id,
    });
    if (employeError) {
      // Pas de compte à moitié créé : on annule la fiche et l'identité Auth.
      await db.from('users').delete().eq('username', username);
      await db.auth.admin.deleteUser(created.user.id).catch(() => undefined);
      console.error('[create-user] échec insertion employé', employeError.code, employeError.message);
      return sendError(res, 500, 'Fiche employé non enregistrée. Réessayez.');
    }
  }

  // 3) Parent : fiche identité (prénom, nom, téléphone). Non bloquante —
  //    le ParentGate redemandera les informations manquantes à la connexion.
  if (role === 'client') {
    await db
      .from('parent_profiles')
      .upsert(
        {
          parent_username: username,
          first_name: firstName,
          last_name: lastName,
          phone,
        },
        { onConflict: 'parent_username' },
      )
      .then(() => undefined, () => undefined);
  }

  return sendJson(res, 201, { ok: true, username, role });
}
