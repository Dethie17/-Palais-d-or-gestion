/**
 * POST /api/dangote
 *
 * Point d'entrée unique du module Dangote Pro. Les opérations qui engagent
 * de l'argent ou qui doivent rester atomiques passent par ici : validation
 * d'un repas, annulation, dépôt de budget, paiement SycaPay, rotation de QR.
 *
 * Les lectures (employés, menus, historique) restent faites directement par
 * le navigateur sous RLS : le serveur n'a pas à relayer ce que PostgreSQL
 * sait déjà filtrer.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { adminClient, isMissingFunction } from './_lib/supabaseAdmin.js';
import { requireRole, type AppRole, type Caller } from './_lib/session.js';
import { insertUserProfile } from './_lib/profile.js';
import {
  authEmailDomain,
  isValidUsername,
  normalizeUsername,
  STAFF_SIGNUP_FLAG,
} from './_lib/username.js';
import { personalQrToken } from './_lib/qrToken.js';
import { settle, type SettleOutcome } from './_lib/settle.js';
import {
  call,
  describeError,
  isAccepted,
  isRetryableCallError,
  isSycaPayConfigured,
  readConfig,
  SycaPayCertificateError,
  SycaPayConfigError,
  SycaPayTransportError,
  type CheckoutSessionResponse,
  type InitiateResponse,
  type StatusResponse,
} from './_lib/sycapay.js';
import {
  handlePreflight,
  methodNotAllowed,
  normalizeLocalPhone,
  parseAmount,
  readJson,
  sanitizeMetadata,
  sendError,
  sendJson,
} from './_lib/http.js';
import { enforceIpRateLimit, enforceKeyRateLimit } from './_lib/rateLimit.js';

export const config = { runtime: 'nodejs' };

const DANGOTE_STAFF: AppRole[] = ['rh', 'superviseur-dangote', 'agent-dangote', 'agent-miams'];
const DANGOTE_RH: AppRole[] = ['rh'];
const MIAMS_ROLES: AppRole[] = ['agent-miams'];
const ENTRY_ROLES: AppRole[] = ['agent-dangote'];
const CARD_RECHARGE_ROLES: AppRole[] = ['rh', 'superviseur-dangote', 'agent-miams'];

type Body = Record<string, unknown>;

interface EmployeeRow {
  id: string;
  entite_id: string;
  matricule: string;
  nom: string;
  prenom: string;
  poste?: string | null;
  service?: string | null;
  actif: boolean;
  qr_token?: string | null;
  repas_restants?: number | null;
  pin_hash?: string | null;
  pin_must_change?: boolean | null;
  pin_failed_count?: number | null;
  pin_locked_until?: string | null;
}


interface ApiError extends Error {
  code?: string;
  details?: string;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function numberOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function bool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function schemaMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST205'
    || error.code === '42P01'
    || /could not find the table|relation .* does not exist/i.test(error.message ?? '')
  );
}

function failSchema(res: ServerResponse): void {
  sendError(
    res,
    503,
    'Module Dangote incomplet : exécutez supabase-dangote-pro.sql puis supabase-dangote-bon-20.sql dans le SQL Editor Supabase.',
    { code: 'dangote-schema-missing' },
  );
}

function failDb(res: ServerResponse, error: ApiError | null): void {
  if (schemaMissing(error)) return failSchema(res);
  sendError(res, 500, error?.message ?? 'Erreur base de données.');
}


function employeePinSecret(): string {
  return (process.env.DANGOTE_PIN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || 'orestos-dangote-pin').trim();
}
function hashEmployeePin(entiteId: string, matricule: string, pin: string): string {
  return createHmac('sha256', employeePinSecret()).update(`dangote-pin:${entiteId}:${matricule.toLowerCase()}:${pin}`).digest('hex');
}
function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function generatePin(): string { return String(randomInt(100000, 1000000)); }
function cleanPin(value: unknown): string { return typeof value === 'string' ? value.trim().replace(/\s+/g, '') : ''; }
function normalizeMatricule(value: unknown): string { return text(value).toUpperCase(); }

function qrTokenForMatricule(matricule: string, username = ''): string {
  const base = `DANGOTE|${matricule.trim().toUpperCase()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < base.length; i++) {
    const c = base.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 + c, 31);
  }
  const n = (Math.abs(h1) * 31 + Math.abs(h2)) % (36 ** 8);
  const suffix = n.toString(36).toUpperCase().padStart(6, '0');
  const cleanMat = matricule.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32) || 'EMP';
  // format lisible + unique; le scanner accepte qr_token OU matricule
  void username;
  return `DGT-${cleanMat}-${suffix}`;
}
function newQrToken(): string {
  return `DGT-${randomBytes(8).toString('hex').toUpperCase()}`;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function publicBaseUrl(): string {
  const configured = (
    process.env.DANGOTE_APP_URL
    ?? process.env.APP_URL
    ?? ''
  ).trim();
  if (configured.startsWith('https://')) return configured.replace(/\/+$/, '');
  return 'https://orestosn.com';
}

function resolveEntite(caller: Caller, requested: unknown): string | null {
  const explicit = text(requested);
  if (explicit) return caller.entiteId && explicit !== caller.entiteId ? null : explicit;
  return caller.entiteId ?? null;
}

function ensureStaffEntity(caller: Caller, body: Body): { entiteId: string } | null {
  const entiteId = resolveEntite(caller, body.entiteId);
  return entiteId ? { entiteId } : null;
}

async function findEmployeeByScan(
  db: SupabaseClient,
  entiteId: string,
  rawCode: string,
): Promise<EmployeeRow | null> {
  const code = rawCode.trim();
  if (!code) return null;

  const columns = 'id, entite_id, matricule, nom, prenom, service, poste, actif, qr_token, repas_restants';

  const { data: byToken } = await db
    .from('dangote_employes')
    .select(columns)
    .eq('entite_id', entiteId)
    .eq('qr_token', code)
    .maybeSingle();
  if (byToken) return byToken as EmployeeRow;

  const { data: byMatricule } = await db
    .from('dangote_employes')
    .select(columns)
    .eq('entite_id', entiteId)
    .ilike('matricule', code)
    .maybeSingle();
  return (byMatricule as EmployeeRow | null) ?? null;
}

function scanResult(res: ServerResponse, result: Record<string, unknown>): void {
  const outcome = String(result.outcome ?? 'error');
  if (outcome === 'forbidden') return sendJson(res, 403, { ok: false, ...result });
  if (outcome === 'not_found') return sendJson(res, 404, { ok: false, ...result });
  if (outcome === 'entree' || outcome === 'deja_entree') {
    return sendJson(res, 200, { ok: outcome === 'entree', ...result });
  }
  return sendJson(res, 409, { ok: false, ...result });
}

async function scanEntry(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  if (!ENTRY_ROLES.includes(caller.role)) {
    return sendError(res, 403, "Seul l'agent Dangote enregistre les entrées.");
  }
  const code = text(body.code) || text(body.qrToken) || text(body.matricule);
  if (!code) return sendError(res, 400, 'Scannez le bon ou saisissez le matricule.');

  const employe = await findEmployeeByScan(db, entiteId, code);
  if (!employe) return sendError(res, 404, 'Bon repas ou matricule introuvable.');
  if (!employe.actif) return sendError(res, 409, 'Ce compte employé est désactivé.');

  const { data, error } = await db.rpc('dangote_scan_entree', {
    p_entite_id: entiteId,
    p_employe_id: employe.id,
    p_acteur_id: caller.userId,
    p_acteur_username: caller.username,
  });
  if (error) {
    if (isMissingFunction(error) || schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }
  const result = (data ?? {}) as Record<string, unknown>;
  return scanResult(res, {
    ...result,
    employe_id: employe.id,
    matricule: employe.matricule,
    nom: employe.nom,
    prenom: employe.prenom,
    service: employe.service ?? null,
    repas_restants: employe.repas_restants ?? result.repas_restants ?? 0,
  });
}

async function prepareMeal(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  if (!MIAMS_ROLES.includes(caller.role)) {
    return sendError(res, 403, "Seul l'agent MIAM'S valide et débite le repas.");
  }
  const code = text(body.code) || text(body.qrToken) || text(body.matricule);
  if (!code) return sendError(res, 400, 'Scannez le bon ou saisissez le matricule.');

  const employe = await findEmployeeByScan(db, entiteId, code);
  if (!employe) return sendError(res, 404, 'Bon repas ou matricule introuvable.');
  if (!employe.actif) return sendError(res, 409, 'Ce compte employé est désactivé.');

  const { data: entree } = await db
    .from('dangote_entrees')
    .select('id, statut, scanne_par_username, scanne_le')
    .eq('entite_id', entiteId)
    .eq('employe_id', employe.id)
    .eq('date_jour', new Date().toISOString().slice(0, 10))
    .maybeSingle();
  if (!entree || (entree as { statut?: string }).statut !== 'en_attente') {
    return sendJson(res, 409, {
      ok: false,
      outcome: 'entree_requise',
      message: "L'agent Dangote doit d'abord scanner l'entrée de cet employé aujourd'hui.",
    });
  }

  const { data: dejaRepas } = await db
    .from('dangote_repas')
    .select('id')
    .eq('entite_id', entiteId)
    .eq('employe_id', employe.id)
    .eq('date_jour', new Date().toISOString().slice(0, 10))
    .eq('statut', 'valide')
    .maybeSingle();
  if (dejaRepas) {
    return sendJson(res, 409, {
      ok: false,
      outcome: 'deja_repas',
      message: 'Ce repas a déjà été validé aujourd’hui.',
      repas_restants: employe.repas_restants ?? 0,
    });
  }

  const [{ data: params }, { data: budget }, { data: menus }] = await Promise.all([
    db.from('dangote_parametres').select('prix_standard, prix_premium, subvention_jour, devise').eq('entite_id', entiteId).maybeSingle(),
    db.from('dangote_budget').select('solde').eq('entite_id', entiteId).maybeSingle(),
    db.from('dangote_menus').select('id, type_repas, prix').eq('entite_id', entiteId).eq('actif', true)
      .eq('date_jour', new Date().toISOString().slice(0, 10)),
  ]);

  const p = (params ?? {}) as { prix_standard?: number; prix_premium?: number; subvention_jour?: number; devise?: string };
  const menuPrices = new Map(
    ((menus ?? []) as { id: string; type_repas: string; prix: number }[]).map((menu) => [menu.type_repas, menu]),
  );
  const standardMenu = menuPrices.get('standard');
  const premiumMenu = menuPrices.get('premium');
  const standard = standardMenu?.prix != null ? Number(standardMenu.prix) : Number(p.prix_standard ?? 0);
  const premium = premiumMenu?.prix != null ? Number(premiumMenu.prix) : Number(p.prix_premium ?? 0);
  const subvention = Number(p.subvention_jour ?? 0);

  return sendJson(res, 200, {
    ok: true,
    outcome: 'pret',
    employe_id: employe.id,
    matricule: employe.matricule,
    nom: employe.nom,
    prenom: employe.prenom,
    service: employe.service ?? null,
    poste: employe.poste ?? null,
    repas_restants: employe.repas_restants ?? 0,
    entree_id: (entree as { id: string }).id,
    scanne_par: (entree as { scanne_par_username?: string }).scanne_par_username ?? null,
    prix_standard: standard,
    prix_premium: premium,
    menu_standard_id: standardMenu?.id ?? null,
    menu_premium_id: premiumMenu?.id ?? null,
    subvention_jour: subvention,
    devise: p.devise ?? 'FCFA',
    budget_solde: Number((budget as { solde?: number } | null)?.solde ?? 0),
  });
}

async function rechargeCards(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  if (!CARD_RECHARGE_ROLES.includes(caller.role)) {
    return sendError(res, 403, 'Droits insuffisants pour recharger les cartes.');
  }
  const quantite = Math.round(numberOrNull(body.quantite) ?? 20);
  if (quantite < 1 || quantite > 500) {
    return sendError(res, 400, 'Quantité invalide (1 à 500 repas).');
  }
  const employeId = text(body.employeId) || null;

  const { data, error } = await db.rpc('dangote_recharger_cartes', {
    p_entite_id: entiteId,
    p_quantite: quantite,
    p_employe_id: employeId,
    p_acteur_id: caller.userId,
    p_acteur_username: caller.username,
  });
  if (error) {
    if (isMissingFunction(error) || schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  const result = (data ?? {}) as Record<string, unknown>;
  const outcome = String(result.outcome ?? 'error');
  if (outcome === 'recharge') return sendJson(res, 200, { ok: true, ...result });
  if (outcome === 'forbidden') return sendJson(res, 403, { ok: false, ...result });
  if (outcome === 'not_found') return sendJson(res, 404, { ok: false, ...result });
  return sendJson(res, 409, { ok: false, ...result });
}

async function pendingEntries(
  db: SupabaseClient,
  res: ServerResponse,
  entiteId: string,
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await db
    .from('dangote_entrees')
    .select('id, employe_id, statut, scanne_par_username, scanne_le, employe:dangote_employes(id, matricule, nom, prenom, service, repas_restants)')
    .eq('entite_id', entiteId)
    .eq('date_jour', today)
    .eq('statut', 'en_attente')
    .order('scanne_le', { ascending: true });
  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }
  return sendJson(res, 200, { ok: true, outcome: 'pending', entries: data ?? [] });
}

async function scanHistory(
  db: SupabaseClient,
  res: ServerResponse,
  entiteId: string,
  body: Body,
): Promise<void> {
  const employeId = text(body.employeId);
  const code = text(body.code) || text(body.qrToken) || text(body.matricule);
  if (!employeId && !code) return sendError(res, 400, 'Employé obligatoire.');

  let employe: EmployeeRow | null = null;
  if (employeId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeId)) {
      return sendError(res, 400, 'Employé invalide.');
    }
    const { data, error } = await db
      .from('dangote_employes')
      .select('id, entite_id, matricule, nom, prenom, service, poste, actif, qr_token, repas_restants')
      .eq('entite_id', entiteId)
      .eq('id', employeId)
      .maybeSingle();
    if (error) {
      if (schemaMissing(error)) return failSchema(res);
      return failDb(res, error as ApiError);
    }
    employe = (data as EmployeeRow | null) ?? null;
  } else {
    employe = await findEmployeeByScan(db, entiteId, code);
  }
  if (!employe) return sendError(res, 404, 'Bon repas ou matricule introuvable.');

  const [repasResult, entreesResult] = await Promise.all([
    db
      .from('dangote_repas')
      .select('id, date_jour, type_repas, prix, statut, created_at, reference')
      .eq('entite_id', entiteId)
      .eq('employe_id', employe.id)
      .order('date_jour', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(100),
    db
      .from('dangote_entrees')
      .select('id, date_jour, statut, scanne_le, scanne_par_username, consomme_le')
      .eq('entite_id', entiteId)
      .eq('employe_id', employe.id)
      .order('date_jour', { ascending: false })
      .order('scanne_le', { ascending: false })
      .limit(100),
  ]);
  const historyError = (repasResult.error ?? entreesResult.error) as ApiError | null;
  if (historyError) {
    if (schemaMissing(historyError)) return failSchema(res);
    return failDb(res, historyError);
  }

  return sendJson(res, 200, {
    ok: true,
    outcome: 'history',
    employe: {
      id: employe.id,
      matricule: employe.matricule,
      nom: employe.nom,
      prenom: employe.prenom,
      service: employe.service ?? null,
      poste: employe.poste ?? null,
      repas_restants: employe.repas_restants ?? 0,
    },
    repas: repasResult.data ?? [],
    entrees: entreesResult.data ?? [],
  });
}

async function audit(
  db: SupabaseClient,
  entiteId: string,
  caller: Caller,
  action: string,
  cibleType: string,
  cibleId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  await db.from('dangote_audit_log').insert({
    entite_id: entiteId,
    acteur_id: caller.userId,
    acteur_username: caller.username,
    action,
    cible_type: cibleType,
    cible_id: cibleId,
    details,
  }).then(() => undefined, () => undefined);
}

// ---------------------------------------------------------------------------
// Repas
// ---------------------------------------------------------------------------
async function validateMeal(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const employeId = text(body.employeId);
  if (!employeId) return sendError(res, 400, 'Employé obligatoire.');

  const typeRepas = text(body.typeRepas) || 'standard';
  if (typeRepas !== 'standard' && typeRepas !== 'premium') {
    return sendError(res, 400, 'Type de repas invalide.');
  }

  const quantite = Math.max(1, Math.min(20, Math.round(numberOrNull(body.quantite) ?? 1)));
  const menuId = text(body.menuId) || null;

  const { data, error } = await db.rpc('dangote_valider_repas', {
    p_entite_id: entiteId,
    p_employe_id: employeId,
    p_type_repas: typeRepas,
    p_menu_id: menuId,
    p_quantite: quantite,
    p_source: text(body.source) || 'qr',
    p_acteur_id: caller.userId,
    p_acteur_username: caller.username,
  });

  if (error) {
    if (isMissingFunction(error) || schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  const result = (data ?? {}) as Record<string, unknown>;
  const outcome = String(result.outcome ?? 'error');
  if (outcome === 'valide') {
    return sendJson(res, 200, { ok: true, ...result });
  }
  if (outcome === 'forbidden') {
    return sendJson(res, 403, { ok: false, ...result });
  }
  if (outcome === 'not_found') {
    return sendJson(res, 404, { ok: false, ...result });
  }
  return sendJson(res, 409, { ok: false, ...result });
}

async function cancelMeal(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const repasId = text(body.repasId);
  if (!repasId) return sendError(res, 400, 'Repas obligatoire.');

  const { data, error } = await db.rpc('dangote_annuler_repas', {
    p_entite_id: entiteId,
    p_repas_id: repasId,
    p_motif: text(body.motif) || null,
    p_acteur_id: caller.userId,
    p_acteur_username: caller.username,
  });

  if (error) {
    if (isMissingFunction(error) || schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  const result = (data ?? {}) as Record<string, unknown>;
  const outcome = String(result.outcome ?? 'error');
  if (outcome === 'annule') return sendJson(res, 200, { ok: true, ...result });
  if (outcome === 'forbidden') return sendJson(res, 403, { ok: false, ...result });
  if (outcome === 'not_found') return sendJson(res, 404, { ok: false, ...result });
  return sendJson(res, 409, { ok: false, ...result });
}

// ---------------------------------------------------------------------------
// Budget et paiements
// ---------------------------------------------------------------------------
const METHOD_SERVICE: Record<string, string> = {
  wave: 'SN_PM_WAVE',
  mobile_money: 'SN_PM_OM',
  card: 'SN_CARD_GIMUEMOA',
};

async function depositInitiate(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  if (!isSycaPayConfigured()) {
    return sendError(res, 503, 'Passerelle SycaPay non configurée sur ce déploiement.');
  }

  const amount = parseAmount(body.montant ?? body.amount);
  if (amount == null) {
    return sendError(res, 400, 'Montant invalide : un entier en FCFA, au moins 100.');
  }

  const method = text(body.methode) || 'wave';
  if (!METHOD_SERVICE[method]) {
    return sendError(res, 400, 'Moyen de paiement invalide. Attendu : wave, mobile_money ou card.');
  }

  const phone = method === 'card' ? null : normalizeLocalPhone(body.telephone ?? body.phone);
  if (method !== 'card' && !phone) {
    return sendError(res, 400, 'Numéro mobile invalide — format Sénégal attendu (77/78/76/75/70…).');
  }

  const reference = `DGT-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;
  const base = publicBaseUrl();
  const successUrl = `${base}/paiement/dangote/ok?ref=${encodeURIComponent(reference)}`;
  const failedUrl = `${base}/paiement/dangote/echec?ref=${encodeURIComponent(reference)}`;

  const { data: inserted, error: insertError } = await db
    .from('dangote_paiements')
    .insert({
      entite_id: entiteId,
      reference,
      montant: amount,
      methode: method,
      statut: 'pending',
      beneficiaire_type: 'budget_entreprise',
      initie_par: caller.userId,
      initie_par_username: caller.username,
      metadata: sanitizeMetadata(body.metadata) ?? null,
    })
    .select('id')
    .single();

  if (insertError) {
    if (schemaMissing(insertError)) return failSchema(res);
    return failDb(res, insertError as ApiError);
  }

  let config;
  try {
    config = readConfig();
  } catch (err) {
    if (err instanceof SycaPayConfigError) return sendError(res, 500, err.message);
    throw err;
  }

  const payerName = text(body.payerName) || 'MIAM\'S Dangote';

  try {
    if (method === 'card') {
      const response = await call<CheckoutSessionResponse>(config, {
        path: '/checkout/session',
        body: {
          loginApi: config.loginApi,
          mdpApi: config.mdpApi,
          montant: amount,
          urlSuccess: successUrl,
          urlFailed: failedUrl,
          merchantReference: reference,
          codeService: METHOD_SERVICE.card,
          payerName,
          metadata: sanitizeMetadata({
            ...(body.metadata as Record<string, unknown> | undefined),
            module: 'dangote',
            reference,
          }),
        },
      });

      if (!isAccepted(response.errorCode) || !response.checkoutUrl) {
        const message = describeError(response);
        await markPaymentFailed(db, reference, String(response.errorCode ?? ''), message);
        return sendJson(res, 400, {
          ok: false,
          error: message,
          errorCode: response.errorCode ?? null,
          retryable: isRetryableCallError(response.errorCode),
        });
      }

      await db.from('dangote_paiements').update({
        provider: 'sycapay',
        provider_url: response.checkoutUrl,
        provider_tx: response.token ?? null,
        provider_status: 'PENDING',
      }).eq('reference', reference);

      return sendJson(res, 200, {
        ok: true,
        reference,
        montant: amount,
        methode: method,
        checkoutUrl: response.checkoutUrl,
        transactionId: response.token ?? null,
      });
    }

    const codeService = METHOD_SERVICE[method];
    const response = await call<InitiateResponse>(config, {
      path: '/initiationTransactionV1',
      body: {
        loginApi: config.loginApi,
        mdpApi: config.mdpApi,
        transaction: {
          montant: amount,
          codeService,
          numeroBeneficiaire: phone,
          idPartenaire: reference,
          url_success: successUrl,
          url_failed: failedUrl,
          nomMarchand: payerName,
          metadata: sanitizeMetadata({
            ...(body.metadata as Record<string, unknown> | undefined),
            module: 'dangote',
            reference,
          }),
        },
      },
    });

    if (!isAccepted(response.errorCode)) {
      const message = describeError(response);
      const alreadyUsed = String(response.errorCode) === '1101';
      if (!alreadyUsed) {
        await markPaymentFailed(db, reference, String(response.errorCode ?? ''), message);
      }
      return sendJson(res, alreadyUsed ? 409 : 400, {
        ok: false,
        error: message,
        errorCode: response.errorCode ?? null,
        retryable: isRetryableCallError(response.errorCode),
        alreadyUsed,
      });
    }

    const expiresAt = response.validFor?.endDateTime
      ? new Date(response.validFor.endDateTime).toISOString()
      : null;

    await db.from('dangote_paiements').update({
      provider: 'sycapay',
      provider_tx: response.transaction?.tokenTX ?? null,
      provider_url: response.urlRedirection ?? null,
      provider_qr: response.qrCode ?? null,
      provider_deep_links: response.deepLinks ? JSON.stringify(response.deepLinks) : null,
      provider_status: 'PENDING',
      provider_expires_at: Number.isNaN(Date.parse(expiresAt ?? '')) ? null : expiresAt,
    }).eq('reference', reference);

    return sendJson(res, 200, {
      ok: true,
      reference,
      montant: amount,
      methode: method,
      redirectUrl: response.urlRedirection ?? null,
      qrCode: response.qrCode ?? null,
      deepLinks: response.deepLinks ?? null,
      validFor: response.validFor ?? null,
      transactionId: response.transaction?.tokenTX ?? null,
    });
  } catch (err) {
    if (err instanceof SycaPayCertificateError) {
      await markPaymentFailed(db, reference, 'mtls-certificate', err.message);
      return sendError(res, 502, err.message, {
        retryable: false,
        status: 'failed',
        errorCode: 'mtls-certificate',
        reference,
      });
    }
    if (err instanceof SycaPayTransportError) {
      return sendError(res, 502, err.message, { retryable: true, reference });
    }
    throw err;
  } finally {
    // Rien à faire : la ligne reste en pending si le transport a échoué, ce
    // qui permet de relancer le statut sans créer un second débit.
    void inserted;
  }
}

async function markPaymentFailed(
  db: SupabaseClient,
  reference: string,
  errorCode: string,
  message: string,
): Promise<void> {
  await db.from('dangote_paiements').update({
    statut: errorCode === 'CANCELED' ? 'cancelled' : 'failed',
    provider_error: [errorCode, message].filter(Boolean).join(' — '),
    settled_at: new Date().toISOString(),
  }).eq('reference', reference).eq('statut', 'pending');
}

async function depositStatus(
  db: SupabaseClient,
  res: ServerResponse,
  entiteId: string,
  body: Body,
): Promise<void> {
  const reference = text(body.reference);
  if (!reference) return sendError(res, 400, 'Référence obligatoire.');

  const { data: payment, error } = await db
    .from('dangote_paiements')
    .select('*')
    .eq('reference', reference)
    .eq('entite_id', entiteId)
    .maybeSingle();

  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }
  if (!payment) return sendError(res, 404, 'Paiement introuvable.');

  const row = payment as Record<string, unknown>;
  const currentStatus = String(row.statut ?? 'pending');
  if (currentStatus !== 'pending') {
    let solde: number | null = null;
    if (currentStatus === 'paid') {
      const { data: budget } = await db
        .from('dangote_budget')
        .select('solde')
        .eq('entite_id', entiteId)
        .maybeSingle();
      solde = budget ? Number((budget as { solde?: number }).solde ?? 0) : null;
    }
    return sendJson(res, 200, {
      ok: true,
      reference,
      status: currentStatus,
      montant: row.montant,
      solde,
      providerStatus: row.provider_status ?? null,
      providerError: row.provider_error ?? null,
      settledAt: row.settled_at ?? null,
    });
  }

  if (!isSycaPayConfigured()) {
    return sendJson(res, 200, {
      ok: true,
      reference,
      status: 'pending',
      message: 'Passerelle SycaPay non configurée : le dépôt reste en attente.',
    });
  }

  let config;
  try {
    config = readConfig();
  } catch (err) {
    if (err instanceof SycaPayConfigError) return sendError(res, 500, err.message);
    throw err;
  }

  let response: StatusResponse;
  try {
    response = await call<StatusResponse>(config, {
      path: '/statusV2',
      body: { loginApi: config.loginApi, mdpApi: config.mdpApi, idPartenaire: reference },
    });
  } catch (err) {
    if (err instanceof SycaPayCertificateError) {
      return sendError(res, 502, err.message, { retryable: false, status: 'unknown', reference });
    }
    if (err instanceof SycaPayTransportError) {
      return sendError(res, 502, err.message, { retryable: true, status: 'unknown', reference });
    }
    throw err;
  }

  const data = response.data;
  if (!data) {
    return sendJson(res, 200, {
      ok: true,
      reference,
      status: 'pending',
      providerStatus: 'PENDING',
      message: describeError(response),
    });
  }

  const tag = typeof data.tag === 'string' ? data.tag : null;
  if (!tag) {
    return sendJson(res, 200, {
      ok: true,
      reference,
      status: 'pending',
      providerStatus: data.statut ?? 'PENDING',
      transactionId: data.tokenTX ?? null,
    });
  }

  let outcome: SettleOutcome;
  try {
    outcome = await settle({
      reference,
      tag,
      providerTx: data.tokenTX ?? null,
      errorCode: data.erreur?.code ?? data.reasonForFailure ?? null,
      errorMessage: data.erreur?.message ?? data.reasonForFailure ?? null,
      eventId: null,
      finalized: data.statut ? data.statut.toUpperCase() === 'FINISHED' : true,
      eventType: `${data.typeService ?? 'transaction'}.${tag}`,
    });
  } catch (err) {
    console.error('[dangote] règlement dépôt impossible :', (err as Error).message);
    return sendError(res, 500, (err as Error).message, { reference });
  }

  const settledStatus = String(outcome.status ?? '');
  const status = settledStatus === 'paid'
    ? 'paid'
    : settledStatus === 'cancelled'
      ? 'cancelled'
      : settledStatus === 'pending'
        ? 'pending'
        : tag === 'SUCCESS'
          ? 'paid'
          : tag === 'CANCELED'
            ? 'cancelled'
            : tag === 'PENDING'
              ? 'pending'
              : 'failed';
  const paid = status === 'paid';
  return sendJson(res, 200, {
    ok: true,
    reference,
    status,
    outcome: outcome.outcome,
    montant: outcome.amount ?? row.montant,
    solde: outcome.balance ?? null,
    providerStatus: data.statut ?? null,
    transactionId: data.tokenTX ?? null,
    errorCode: data.erreur?.code ?? data.reasonForFailure ?? null,
    error: paid || status === 'pending' ? null : data.erreur?.message ?? data.reasonForFailure ?? null,
  });
}

// ---------------------------------------------------------------------------
// Employés
// ---------------------------------------------------------------------------
async function createEmployee(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const nom = text(body.nom);
  const prenom = text(body.prenom);
  if (!nom || !prenom) return sendError(res, 400, 'Nom et prénom obligatoires.');

  const usernameRaw = text(body.username);
  const password = text(body.password);
  const hasAccount = Boolean(usernameRaw || password);

  let username = '';
  if (hasAccount) {
    username = normalizeUsername(usernameRaw);
    if (!isValidUsername(username)) {
      return sendError(res, 400, 'Nom d’utilisateur : 3 à 24 caractères (lettres, chiffres, . _ -).');
    }
    if (password.length < 8) {
      return sendError(res, 400, 'Mot de passe de 8 caractères minimum.');
    }
  }

  const matricule = text(body.matricule) || username || `EMP-${Date.now().toString(36).toUpperCase()}`;
  // QR déterministe par matricule (stable, unique, sans collision entre imports/recréations).
  const qrToken = qrTokenForMatricule(matricule, hasAccount ? username : '');

  let authUserId: string | null = null;
  if (hasAccount) {
    const domain = authEmailDomain();
    const { data: created, error: createError } = await db.auth.admin.createUser({
      email: `${username}@${domain}`,
      password,
      email_confirm: true,
      app_metadata: { oresto: STAFF_SIGNUP_FLAG },
    });
    if (createError || !created?.user) {
      return sendError(res, 400, 'Création impossible : identifiant déjà utilisé ou invalide.');
    }
    authUserId = created.user.id;

    const profileError = await insertUserProfile(
      db,
      {
        username,
        role: 'employe-dangote',
        auth_id: authUserId,
        qr_token: qrToken,
        entite_id: entiteId,
      },
      password,
    );
    if (profileError) {
      await db.auth.admin.deleteUser(authUserId).catch(() => undefined);
      return sendError(res, 500, 'Compte créé, mais fiche métier non enregistrée.');
    }
  }

  const { data, error } = await db
    .from('dangote_employes')
    .insert({
      entite_id: entiteId,
      user_id: authUserId,
      matricule,
      nom,
      prenom,
      service: text(body.service) || null,
      email: text(body.email) || (hasAccount ? `${username}@${authEmailDomain()}` : null),
      telephone: text(body.telephone) || null,
      poste: text(body.poste) || null,
      date_embauche: isDate(text(body.dateEmbauche)) ? text(body.dateEmbauche) : null,
      date_fin: isDate(text(body.dateFin)) ? text(body.dateFin) : null,
      plafond_journalier: numberOrNull(body.plafondJournalier),
      plafond_mensuel: numberOrNull(body.plafondMensuel),
      notes: text(body.notes) || null,
      photo_url: text(body.photoUrl) || null,
      actif: bool(body.actif, true),
      qr_token: qrToken,
    })
    .select('*')
    .single();

  if (error) {
    if (authUserId) {
      await db.from('users').delete().eq('auth_id', authUserId);
      await db.auth.admin.deleteUser(authUserId).catch(() => undefined);
    }
    if (schemaMissing(error)) return failSchema(res);
    if (error.code === '23505') return sendError(res, 409, 'Matricule ou QR déjà utilisé.');
    return failDb(res, error as ApiError);
  }

  await audit(db, entiteId, caller, 'employe.create', 'dangote_employe', String((data as { id?: string }).id), {
    matricule,
    compte: hasAccount,
  });

  return sendJson(res, 201, { ok: true, employe: data, compte: hasAccount, username: hasAccount ? username : null });
}

async function updateEmployee(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const id = text(body.id);
  if (!id) return sendError(res, 400, 'Employé obligatoire.');

  const patch: Record<string, unknown> = {};
  if (body.matricule !== undefined) patch.matricule = text(body.matricule);
  if (body.nom !== undefined) patch.nom = text(body.nom);
  if (body.prenom !== undefined) patch.prenom = text(body.prenom);
  if (body.service !== undefined) patch.service = text(body.service) || null;
  if (body.email !== undefined) patch.email = text(body.email) || null;
  if (body.telephone !== undefined) patch.telephone = text(body.telephone) || null;
  if (body.poste !== undefined) patch.poste = text(body.poste) || null;
  if (body.dateEmbauche !== undefined) patch.date_embauche = isDate(text(body.dateEmbauche)) ? text(body.dateEmbauche) : null;
  if (body.dateFin !== undefined) patch.date_fin = isDate(text(body.dateFin)) ? text(body.dateFin) : null;
  if (body.plafondJournalier !== undefined) patch.plafond_journalier = numberOrNull(body.plafondJournalier);
  if (body.plafondMensuel !== undefined) patch.plafond_mensuel = numberOrNull(body.plafondMensuel);
  if (body.notes !== undefined) patch.notes = text(body.notes) || null;
  if (body.photoUrl !== undefined) patch.photo_url = text(body.photoUrl) || null;
  if (body.actif !== undefined) patch.actif = bool(body.actif);
  patch.updated_at = new Date().toISOString();

  const { data, error } = await db
    .from('dangote_employes')
    .update(patch)
    .eq('id', id)
    .eq('entite_id', entiteId)
    .select('*')
    .single();

  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    if (error.code === '23505') return sendError(res, 409, 'Matricule déjà utilisé.');
    return failDb(res, error as ApiError);
  }

  await audit(db, entiteId, caller, 'employe.update', 'dangote_employe', id, patch);
  return sendJson(res, 200, { ok: true, employe: data });
}

async function revokeEmployeeSession(db: SupabaseClient, matricule: string): Promise<void> {
  try {
    const { data } = await db.from('users').select('auth_id').eq('username', matricule.toLowerCase()).maybeSingle();
    const authId = (data as { auth_id?: string | null } | null)?.auth_id;
    if (authId) await db.auth.admin.signOut(authId).catch(() => undefined);
  } catch { /* best effort */ }
}

async function resetEmployeePin(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const id = text(body.id);
  if (!id) return sendError(res, 400, 'Employé obligatoire.');
  const { data: employe, error } = await db
    .from('dangote_employes')
    .select('id, entite_id, matricule, nom, prenom, poste, service, actif')
    .eq('id', id).eq('entite_id', entiteId).maybeSingle();
  if (error) { if (schemaMissing(error)) return failSchema(res); return failDb(res, error as ApiError); }
  if (!employe) return sendError(res, 404, 'Employé introuvable.');
  const pin = generatePin();
  const pinHash = hashEmployeePin(entiteId, String(employe.matricule), pin);
  const patch = { pin_hash: pinHash, pin_must_change: true, pin_failed_count: 0, pin_locked_until: null, pin_updated_at: new Date().toISOString(), pin_updated_by: caller.username, updated_at: new Date().toISOString() };
  const { error: upErr } = await db.from('dangote_employes').update(patch).eq('id', id).eq('entite_id', entiteId);
  if (upErr) {
    if (schemaMissing(upErr)) return failSchema(res);
    const msg = (upErr as ApiError).message || '';
      if (/pin_hash|column/i.test(msg)) return sendError(res, 400, 'Colonnes PIN absentes. Exécutez la requête SQL Supabase fournie.');
    return failDb(res, upErr as ApiError);
  }
  await revokeEmployeeSession(db, String(employe.matricule));
  await audit(db, entiteId, caller, 'employe.pin.reset', 'dangote_employe', id, { matricule: employe.matricule });
  return sendJson(res, 200, { ok: true, pin, employe: { id: employe.id, matricule: employe.matricule, nom: employe.nom, prenom: employe.prenom, poste: (employe as unknown as EmployeeRow).poste ?? null, service: (employe as unknown as EmployeeRow).service ?? null } });
}

async function resetEmployeePinBulk(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
): Promise<void> {
  const { data: employes, error } = await db
    .from('dangote_employes')
    .select('id, entite_id, matricule, nom, prenom, poste, service, actif')
    .eq('entite_id', entiteId)
    .order('nom', { ascending: true });
  if (error) { if (schemaMissing(error)) return failSchema(res); return failDb(res, error as ApiError); }
  const list = (employes ?? []) as unknown as EmployeeRow[];
  if (list.length === 0) return sendError(res, 400, 'Aucun employé trouvé.');
  const results: Array<{ id:string; matricule:string; nom:string; prenom:string; poste:string|null; service:string|null; pin:string }> = [];
  const now = new Date().toISOString();
  for (const employe of list) {
    const pin = generatePin();
    const pinHash = hashEmployeePin(entiteId, String(employe.matricule), pin);
    const { error: upErr } = await db.from('dangote_employes').update({ pin_hash: pinHash, pin_must_change: true, pin_failed_count: 0, pin_locked_until: null, pin_updated_at: now, pin_updated_by: caller.username, updated_at: now }).eq('id', employe.id).eq('entite_id', entiteId);
    if (upErr) {
      const msg = (upErr as ApiError).message || '';
    if (/pin_hash|column/i.test(msg)) return sendError(res, 400, 'Colonnes PIN absentes. Exécutez la requête SQL Supabase fournie.');
      return failDb(res, upErr as ApiError);
    }
    results.push({ id: employe.id, matricule: employe.matricule, nom: employe.nom, prenom: employe.prenom, poste: employe.poste ?? null, service: employe.service ?? null, pin });
  }
  await audit(db, entiteId, caller, 'employe.pin.reset_bulk', 'dangote_employe', null, { count: results.length });
  return sendJson(res, 200, { ok: true, count: results.length, pins: results });
}

async function toggleEmployee(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const id = text(body.id);
  if (!id) return sendError(res, 400, 'Employé obligatoire.');
  const actif = bool(body.actif, true);

  const { data, error } = await db
    .from('dangote_employes')
    .update({ actif, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('entite_id', entiteId)
    .select('*')
    .single();

  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }
  if (!actif) {
    const matricule = (data as unknown as EmployeeRow | null)?.matricule;
    if (typeof matricule === 'string' && matricule) await revokeEmployeeSession(db, matricule);
  }
  await audit(db, entiteId, caller, actif ? 'employe.activer' : 'employe.desactiver', 'dangote_employe', id, { actif });
  return sendJson(res, 200, { ok: true, employe: data });
}

async function rotateQr(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const id = text(body.id);
  if (!id) return sendError(res, 400, 'Employé obligatoire.');

  const { data, error } = await db.rpc('dangote_rotate_qr', {
    p_entite_id: entiteId,
    p_employe_id: id,
    p_acteur_id: caller.userId,
    p_acteur_username: caller.username,
  });

  if (error) {
    if (isMissingFunction(error) || schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  const result = (data ?? {}) as Record<string, unknown>;
  if (result.outcome === 'ok') return sendJson(res, 200, { ok: true, ...result });
  if (result.outcome === 'forbidden') return sendJson(res, 403, { ok: false, ...result });
  return sendJson(res, 404, { ok: false, ...result });
}

// ---------------------------------------------------------------------------
// Catalogue / menus
// ---------------------------------------------------------------------------
async function saveMenu(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const dateJour = text(body.dateJour);
  if (!isDate(dateJour)) return sendError(res, 400, 'Date invalide (AAAA-MM-JJ).');

  const typeRepas = text(body.typeRepas) || 'standard';
  if (typeRepas !== 'standard' && typeRepas !== 'premium') {
    return sendError(res, 400, 'Type de menu invalide.');
  }

  const titre = text(body.titre);
  if (!titre) return sendError(res, 400, 'Titre du menu obligatoire.');

  const prix = numberOrNull(body.prix);
  if (prix == null || prix < 0) return sendError(res, 400, 'Prix du menu invalide.');

  const { data: menu, error } = await db
    .from('dangote_menus')
    .upsert({
      entite_id: entiteId,
      date_jour: dateJour,
      type_repas: typeRepas,
      titre,
      description: text(body.description) || null,
      prix,
      actif: bool(body.actif, true),
      created_by: caller.userId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'entite_id,date_jour,type_repas' })
    .select('*')
    .single();

  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  const menuRow = menu as { id: string };
  await db.from('dangote_menu_plats').delete().eq('menu_id', menuRow.id);

  const plats = Array.isArray(body.plats) ? body.plats : [];
  if (plats.length > 0) {
    const rows = plats
      .map((item) => {
        const plat = item as Record<string, unknown>;
        const platId = text(plat.platId ?? plat.id);
        if (!platId) return null;
        return {
          menu_id: menuRow.id,
          plat_id: platId,
          quantite: Math.max(1, Math.round(numberOrNull(plat.quantite) ?? 1)),
        };
      })
      .filter((row): row is { menu_id: string; plat_id: string; quantite: number } => row !== null);

    if (rows.length > 0) {
      const { error: platsError } = await db.from('dangote_menu_plats').insert(rows);
      if (platsError) return failDb(res, platsError as ApiError);
    }
  }

  await audit(db, entiteId, caller, 'menu.save', 'dangote_menu', menuRow.id, {
    date_jour: dateJour,
    type_repas: typeRepas,
    titre,
    prix,
  });

  return sendJson(res, 200, { ok: true, menu });
}

async function deleteMenu(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const id = text(body.id);
  if (!id) return sendError(res, 400, 'Menu obligatoire.');

  const { error } = await db.from('dangote_menus').delete().eq('id', id).eq('entite_id', entiteId);
  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  await audit(db, entiteId, caller, 'menu.delete', 'dangote_menu', id, {});
  return sendJson(res, 200, { ok: true });
}

async function savePlat(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const nom = text(body.nom);
  if (!nom) return sendError(res, 400, 'Nom du plat obligatoire.');
  const prix = numberOrNull(body.prix);
  if (prix == null || prix < 0) return sendError(res, 400, 'Prix du plat invalide.');

  const id = text(body.id);
  const row: Record<string, unknown> = {
    entite_id: entiteId,
    categorie_id: text(body.categorieId) || null,
    nom,
    description: text(body.description) || null,
    prix,
    cout: numberOrNull(body.cout),
    image_url: text(body.imageUrl) || null,
    est_premium: bool(body.estPremium),
    disponible: bool(body.disponible, true),
    stock_quantite: numberOrNull(body.stockQuantite),
    stock_alerte: numberOrNull(body.stockAlerte),
    updated_at: new Date().toISOString(),
  };
  if (id) {
    row.id = id;
    const { data: existing, error: lookupError } = await db
      .from('dangote_plats')
      .select('id')
      .eq('id', id)
      .eq('entite_id', entiteId)
      .maybeSingle();
    if (lookupError) {
      if (schemaMissing(lookupError)) return failSchema(res);
      return failDb(res, lookupError as ApiError);
    }
    if (!existing) return sendError(res, 404, 'Plat introuvable.');
  }

  const { data, error } = await db.from('dangote_plats').upsert(row).select('*').single();
  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  await audit(db, entiteId, caller, id ? 'plat.update' : 'plat.create', 'dangote_plat', String((data as { id?: string }).id), { nom, prix });
  return sendJson(res, 200, { ok: true, plat: data });
}

async function deletePlat(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const id = text(body.id);
  if (!id) return sendError(res, 400, 'Plat obligatoire.');
  const { error } = await db.from('dangote_plats').delete().eq('id', id).eq('entite_id', entiteId);
  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }
  await audit(db, entiteId, caller, 'plat.delete', 'dangote_plat', id, {});
  return sendJson(res, 200, { ok: true });
}

async function saveCategorie(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const nom = text(body.nom);
  if (!nom) return sendError(res, 400, 'Nom de catégorie obligatoire.');
  const id = text(body.id);
  const row: Record<string, unknown> = {
    entite_id: entiteId,
    nom,
    description: text(body.description) || null,
    ordre: Math.round(numberOrNull(body.ordre) ?? 0),
    actif: bool(body.actif, true),
  };
  if (id) {
    row.id = id;
    const { data: existing, error: lookupError } = await db
      .from('dangote_categories')
      .select('id')
      .eq('id', id)
      .eq('entite_id', entiteId)
      .maybeSingle();
    if (lookupError) {
      if (schemaMissing(lookupError)) return failSchema(res);
      return failDb(res, lookupError as ApiError);
    }
    if (!existing) return sendError(res, 404, 'Catégorie introuvable.');
  }

  const { data, error } = await db.from('dangote_categories').upsert(row).select('*').single();
  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    if (error.code === '23505') return sendError(res, 409, 'Cette catégorie existe déjà.');
    return failDb(res, error as ApiError);
  }

  await audit(db, entiteId, caller, id ? 'categorie.update' : 'categorie.create', 'dangote_categorie', String((data as { id?: string }).id), { nom });
  return sendJson(res, 200, { ok: true, categorie: data });
}

// ---------------------------------------------------------------------------
// Paramètres / factures
// ---------------------------------------------------------------------------
async function saveSettings(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const stringFields: [string, string][] = [
    ['nomRestaurant', 'nom_restaurant'],
    ['devise', 'devise'],
    ['heureOuverture', 'heure_ouverture'],
    ['heureFermeture', 'heure_fermeture'],
  ];
  for (const [input, column] of stringFields) {
    if (body[input] !== undefined) patch[column] = text(body[input]);
  }
  const numberFields: [string, string][] = [
    ['prixStandard', 'prix_standard'],
    ['prixPremium', 'prix_premium'],
    ['subventionJour', 'subvention_jour'],
    ['valeurTicket', 'valeur_ticket'],
    ['ticketsParTalon', 'tickets_par_talon'],
    ['quotaRepasJour', 'quota_repas_jour'],
    ['quotaRepasMois', 'quota_repas_mois'],
    ['budgetAlerteSeuil', 'budget_alerte_seuil'],
  ];
  for (const [input, column] of numberFields) {
    if (body[input] !== undefined) patch[column] = numberOrNull(body[input]);
  }
  if (body.autoSubvention !== undefined) patch.auto_subvention = bool(body.autoSubvention, true);

  const { data, error } = await db
    .from('dangote_parametres')
    .upsert({ entite_id: entiteId, ...patch }, { onConflict: 'entite_id' })
    .select('*')
    .single();

  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  await audit(db, entiteId, caller, 'parametres.update', 'dangote_parametres', entiteId, patch);
  return sendJson(res, 200, { ok: true, parametres: data });
}

async function generateFacture(
  db: SupabaseClient,
  res: ServerResponse,
  caller: Caller,
  entiteId: string,
  body: Body,
): Promise<void> {
  const debut = text(body.debut) || `${today().slice(0, 7)}-01`;
  const fin = text(body.fin) || today();
  if (!isDate(debut) || !isDate(fin)) return sendError(res, 400, 'Période invalide.');

  const { data: repas, error } = await db
    .from('dangote_repas')
    .select('prix, subvention_appliquee, retenue_salaire')
    .eq('entite_id', entiteId)
    .gte('date_jour', debut)
    .lte('date_jour', fin)
    .eq('statut', 'valide');

  if (error) {
    if (schemaMissing(error)) return failSchema(res);
    return failDb(res, error as ApiError);
  }

  const rows = (repas ?? []) as { prix?: number; subvention_appliquee?: number; retenue_salaire?: number }[];
  const total = rows.reduce((sum, row) => sum + Number(row.prix ?? 0), 0);
  const subvention = rows.reduce((sum, row) => sum + Number(row.subvention_appliquee ?? 0), 0);
  const retenues = rows.reduce((sum, row) => sum + Number(row.retenue_salaire ?? 0), 0);
  const numero = `FAC-${debut.slice(0, 7)}-${randomBytes(3).toString('hex').toUpperCase()}`;

  const { data, error: insertError } = await db
    .from('dangote_factures')
    .insert({
      entite_id: entiteId,
      numero,
      periode_debut: debut,
      periode_fin: fin,
      montant_total: total,
      montant_subvention: subvention,
      montant_retenues: retenues,
      statut: 'emise',
      created_by: caller.userId,
    })
    .select('*')
    .single();

  if (insertError) {
    if (schemaMissing(insertError)) return failSchema(res);
    return failDb(res, insertError as ApiError);
  }

  await audit(db, entiteId, caller, 'facture.generate', 'dangote_facture', String((data as { id?: string }).id), {
    periode_debut: debut,
    periode_fin: fin,
    total,
    subvention,
    retenues,
  });

  return sendJson(res, 201, { ok: true, facture: data });
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------
async function loginEmployeeAction(req: IncomingMessage, res: ServerResponse, body: Body) {
  const matricule = normalizeMatricule(body.matricule);
  const pin = cleanPin(body.pin);
  if (!matricule) return sendError(res, 400, 'Matricule requis.');
  if (!enforceIpRateLimit(req, res, 'dangote:login-employee', 60, 5 * 60_000)) return;
  if (!enforceKeyRateLimit(res, 'dangote:login-employee', matricule.toLowerCase(), 10, 15 * 60_000)) return;
  const db = adminClient();
  let employe: EmployeeRow | null = null;
  let empErr: { message?: string } | null = null;
  {
    const r = await db
      .from('dangote_employes')
      .select('id, entite_id, matricule, nom, prenom, actif, qr_token, pin_hash, pin_must_change, pin_failed_count, pin_locked_until')
      .ilike('matricule', matricule)
      .maybeSingle();
    employe = r.data; empErr = r.error;
    if (empErr && /pin_hash|column/i.test(String(empErr.message || ''))) {
      const r2 = await db
        .from('dangote_employes')
        .select('id, entite_id, matricule, nom, prenom, actif, qr_token')
        .ilike('matricule', matricule)
        .maybeSingle();
      employe = r2.data; empErr = r2.error;
    }
  }
  if (empErr || !employe) return sendError(res, 401, 'Matricule non reconnu. Vérifiez votre matricule.');
  if (!employe.actif) return sendError(res, 403, 'Ce compte employé est désactivé. Contactez la RH.');

  const storedPinHash = typeof employe.pin_hash === 'string' ? employe.pin_hash : '';
  if (storedPinHash) {
    if (!pin) return sendError(res, 400, 'Code PIN requis.');
    if (!/^\d{4,8}$/.test(pin)) return sendError(res, 400, 'Code PIN invalide.');
    const lockedUntil = employe.pin_locked_until ? Date.parse(String(employe.pin_locked_until)) : 0;
    if (lockedUntil > Date.now()) return sendError(res, 429, 'Compte temporairement verrouillé. Réessayez plus tard ou contactez la RH.');
    const expected = hashEmployeePin(String(employe.entite_id), String(employe.matricule), pin);
    if (!safeEqualHex(expected, storedPinHash)) {
      const failed = Number(employe.pin_failed_count ?? 0) + 1;
      const patch: Record<string, unknown> = { pin_failed_count: failed };
      if (failed >= 5) { patch.pin_locked_until = new Date(Date.now() + 15 * 60_000).toISOString(); patch.pin_failed_count = 0; }
      await db.from('dangote_employes').update(patch).eq('id', employe.id);
      return sendError(res, 401, 'Matricule ou code PIN incorrect.');
    }
    await db.from('dangote_employes').update({ pin_failed_count: 0, pin_locked_until: null }).eq('id', employe.id);
  }

  const username = String(employe.matricule).trim().toLowerCase();
  const email = `${username}@${authEmailDomain()}`;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || 'orestos-dangote-employee';
  const password = createHmac('sha256', secret).update(`dangote-employee:${username}`).digest('hex').slice(0, 32);

  const { passwordAuthClient } = await import('./_lib/supabaseAdmin.js');
  const { findAuthUserByEmail } = await import('./_lib/parentAuth.js');
  const authDb = passwordAuthClient();
  let authUser = await findAuthUserByEmail(db, email);
  if (!authUser) {
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { oresto: STAFF_SIGNUP_FLAG } });
    if (!created.error && created.data?.user) authUser = { id: created.data.user.id };
  }
  if (!authUser) return sendError(res, 500, "Impossible d'ouvrir la session employé. Réessayez.");
  await db.auth.admin.updateUserById(authUser.id, { email, email_confirm: true, password, app_metadata: { oresto: STAFF_SIGNUP_FLAG } }).catch(() => undefined);

  const { data: profile } = await db.from('users').select('username, role, auth_id').eq('username', username).maybeSingle();
  if (!profile) {
    await insertUserProfile(db, { username, role: 'employe-dangote', auth_id: authUser.id, qr_token: employe.qr_token || personalQrToken(username), entite_id: employe.entite_id }, password);
  } else {
    await db.from('users').update({ auth_id: authUser.id, role: 'employe-dangote', entite_id: employe.entite_id }).eq('username', username);
  }

  const { data, error } = await authDb.auth.signInWithPassword({ email, password });
  if (error || !data?.session) return sendError(res, 500, 'Connexion impossible pour le moment. Réessayez.');
  return sendJson(res, 200, { ok: true, accessToken: data.session.access_token, refreshToken: data.session.refresh_token, username, role: 'employe-dangote', mustChangePin: Boolean(employe.pin_must_change) });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') return methodNotAllowed(req, res, ['POST']);

  let body: Body;
  try {
    body = await readJson<Body>(req);
  } catch {
    return sendError(res, 400, 'Corps JSON invalide.');
  }

  const action = text(body.action);
  if (!action) return sendError(res, 400, 'Action obligatoire.');

  if (action === 'login-employee') {
    return sendError(res, 410, "L'espace employé a été supprimé : présentez votre bon repas à l'agent Dangote.");
  }

  const caller = await requireRole(req, res, DANGOTE_STAFF);
  if (!caller) return;

  const db = adminClient();
  const scope = ensureStaffEntity(caller, body);
  if (!scope) {
    return sendError(res, 403, 'Entité Dangote non autorisée.');
  }
  const { entiteId } = scope;

  const rhOnly = new Set([
    'deposit.initiate', 'deposit.status', 'deposit.manual',
    'facture.generate',
    'employee.create', 'employee.update', 'employee.toggle', 'employee.rotateQr', 'employee.reset-pin', 'employee.reset-pin-bulk',
  ]);
  if (rhOnly.has(action) && !DANGOTE_RH.includes(caller.role)) {
    return sendError(res, 403, 'Opération réservée à la Direction du Capital Humain.');
  }

  // Les agents de terrain n'ont que leur geste de service : aucune
  // administration, aucun menu, aucun règlement.
  if (caller.role === 'agent-dangote' && !['entry.scan', 'employee.scanHistory'].includes(action)) {
    return sendError(res, 403, "L'agent Dangote ne peut qu'enregistrer les entrées et consulter l'historique du bon.");
  }
  if (caller.role === 'agent-miams' && !['entry.pending', 'meal.prepare', 'meal.validate', 'card.recharge', 'employee.scanHistory'].includes(action)) {
    return sendError(res, 403, "L'agent MIAM'S ne peut que valider les repas, recharger les cartes et consulter l'historique du bon.");
  }

  try {
    switch (action) {
      case 'entry.scan':
        return await scanEntry(db, res, caller, entiteId, body);
      case 'employee.scanHistory':
        return await scanHistory(db, res, entiteId, body);
      case 'entry.pending':
        if (!['rh', 'superviseur-dangote', 'agent-miams'].includes(caller.role)) {
          return sendError(res, 403, "Seul MIAM'S consulte les entrées en attente.");
        }
        return await pendingEntries(db, res, entiteId);
      case 'meal.prepare':
        return await prepareMeal(db, res, caller, entiteId, body);
      case 'card.recharge':
        return await rechargeCards(db, res, caller, entiteId, body);
      case 'meal.validate':
        return await validateMeal(db, res, caller, entiteId, body);
      case 'meal.cancel':
        return await cancelMeal(db, res, caller, entiteId, body);
      case 'deposit.initiate':
        return await depositInitiate(db, res, caller, entiteId, body);
      case 'deposit.status':
        return await depositStatus(db, res, entiteId, body);
      case 'deposit.manual':
        return sendError(
          res,
          410,
          'Dépôts manuels désactivés. Créditez le compte repas via SycaPay.',
        );
      case 'employee.create':
        return await createEmployee(db, res, caller, entiteId, body);
      case 'employee.update':
        return await updateEmployee(db, res, caller, entiteId, body);
      case 'employee.toggle':
        return await toggleEmployee(db, res, caller, entiteId, body);
      case 'employee.rotateQr':
        return await rotateQr(db, res, caller, entiteId, body);
      case 'employee.reset-pin':
        return await resetEmployeePin(db, res, caller, entiteId, body);
      case 'employee.reset-pin-bulk':
        return await resetEmployeePinBulk(db, res, caller, entiteId);
      case 'menu.save':
        return await saveMenu(db, res, caller, entiteId, body);
      case 'menu.delete':
        return await deleteMenu(db, res, caller, entiteId, body);
      case 'plat.save':
        return await savePlat(db, res, caller, entiteId, body);
      case 'plat.delete':
        return await deletePlat(db, res, caller, entiteId, body);
      case 'categorie.save':
        return await saveCategorie(db, res, caller, entiteId, body);
      case 'settings.save':
        return await saveSettings(db, res, caller, entiteId, body);
      case 'facture.generate':
        return await generateFacture(db, res, caller, entiteId, body);
      default:
        return sendError(res, 400, `Action inconnue : ${action}.`);
    }
  } catch (err) {
    const error = err as ApiError;
    if (schemaMissing(error)) return failSchema(res);
    console.error('[dangote]', action, error.message);
    return sendError(res, 500, error.message || 'Erreur interne du module Dangote.');
  }
}
