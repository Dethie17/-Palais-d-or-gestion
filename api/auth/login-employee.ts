import type { IncomingMessage, ServerResponse } from 'node:http';
import { adminClient, passwordAuthClient, SupabaseAdminConfigError } from '../_lib/supabaseAdmin.js';
import { authEmailForUser, findAuthUserByEmail } from '../_lib/parentAuth.js';
import {
  handlePreflight,
  methodNotAllowed,
  readJson,
  rejectForeignOrigin,
  sendError,
  sendJson,
} from '../_lib/http.js';
import { enforceIpRateLimit, enforceKeyRateLimit } from '../_lib/rateLimit.js';
import { insertUserProfile } from '../_lib/profile.js';
import { personalQrToken } from '../_lib/qrToken.js';
import { STAFF_SIGNUP_FLAG } from '../_lib/username.js';
import { createHmac } from 'node:crypto';

interface LoginBody { matricule?: unknown; }

function employeePassword(secret: string, matricule: string): string {
  return createHmac('sha256', secret).update(`dangote-employee:${matricule}`).digest('hex').slice(0, 32);
}

function cleanMatricule(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') return methodNotAllowed(req, res, ['POST']);
  if (rejectForeignOrigin(req, res)) return;
  if (!enforceIpRateLimit(req, res, 'auth:login-employee', 60, 5 * 60_000)) return;

  let body: LoginBody;
  try { body = await readJson<LoginBody>(req); } catch { return sendError(res, 400, 'Corps JSON invalide.'); }

  const matricule = cleanMatricule(body.matricule);
  if (!matricule) return sendError(res, 400, 'Matricule requis.');
  if (!enforceKeyRateLimit(res, 'auth:login-employee', matricule, 15, 15 * 60_000)) return;

  let db; let authDb;
  try { db = adminClient(); authDb = passwordAuthClient(); }
  catch (e) { if (e instanceof SupabaseAdminConfigError) return sendError(res, 503, 'Connexion momentanément indisponible.'); throw e; }

  const { data: employe, error: empErr } = await db
    .from('dangote_employes')
    .select('id, entite_id, matricule, nom, prenom, actif, qr_token')
    .ilike('matricule', matricule)
    .maybeSingle();

  if (empErr || !employe) return sendError(res, 401, 'Matricule non reconnu. Vérifiez votre matricule.');
  if (!employe.actif) return sendError(res, 403, 'Ce compte employé est désactivé. Contactez la RH.');

  const username = String(employe.matricule).trim().toLowerCase();
  const email = authEmailForUser(username);
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || 'orestos-dangote-employee';
  const password = employeePassword(secret, username);

  let authUser = await findAuthUserByEmail(db, email);
  if (!authUser) {
    const created = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { oresto: STAFF_SIGNUP_FLAG },
    });
    if (!created.error && created.data?.user) authUser = { id: created.data.user.id };
  }
  if (!authUser) return sendError(res, 500, 'Impossible d\'ouvrir la session employé. Réessayez.');

  await db.auth.admin.updateUserById(authUser.id, {
    email,
    email_confirm: true,
    password,
    app_metadata: { oresto: STAFF_SIGNUP_FLAG },
  }).catch(() => undefined);

  // Ensure profile row exists / linked
  const { data: profile } = await db.from('users').select('username, role, auth_id').eq('username', username).maybeSingle();
  if (!profile) {
    await insertUserProfile(db, {
      username,
      role: 'employe-dangote',
      auth_id: authUser.id,
      qr_token: employe.qr_token || personalQrToken(username),
      entite_id: employe.entite_id,
    }, password);
  } else {
    await db.from('users').update({ auth_id: authUser.id, role: 'employe-dangote', entite_id: employe.entite_id }).eq('username', username);
  }

  const { data, error } = await authDb.auth.signInWithPassword({ email, password });
  if (error || !data?.session) return sendError(res, 500, 'Connexion impossible pour le moment. Réessayez.');

  return sendJson(res, 200, {
    ok: true,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    username,
    role: 'employe-dangote',
  });
}
