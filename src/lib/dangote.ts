import { supabase } from '@/lib/supabase';
import { isValidSnPhone, normalizeSnPhone } from '@/lib/wave';
import type {
  DangoteApiResponse,
  DangoteAuditLog,
  DangoteBudget,
  DangoteCategorie,
  DangoteDashboard,
  DangoteEmploye,
  DangoteEntree,
  DangoteFacture,
  DangoteLedger,
  DangoteMenu,
  DangoteMenuPlat,
  DangotePaiement,
  DangoteParametres,
  DangotePlat,
  DangoteRepas,
  DangoteStats,
} from '@/types/dangote';

export interface DangoteRange {
  debut: string;
  fin: string;
}

interface DbError {
  code?: string;
  message?: string;
}

export function isDangoteSchemaMissing(error: DbError | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST205'
    || error.code === '42P01'
    || /could not find the table|relation .* does not exist/i.test(error.message ?? '')
  );
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function monthStartIso(): string {
  return `${todayIso().slice(0, 7)}-01`;
}

export function shiftDate(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatDateFr(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatTimeFr(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTimeFr(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function historyMonthLabel(month: string): string {
  const date = new Date(`${month.slice(0, 7)}-01T12:00:00`);
  if (Number.isNaN(date.getTime())) return month;
  const label = date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatMoney(value: number | string | null | undefined, devise = 'FCFA'): string {
  const n = Number(value ?? 0);
  return `${(Number.isFinite(n) ? n : 0).toLocaleString('fr-FR')} ${devise}`;
}

export function num(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function employeeName(employe: Pick<DangoteEmploye, 'prenom' | 'nom'> | null | undefined): string {
  if (!employe) return 'Employé inconnu';
  return `${employe.prenom ?? ''} ${employe.nom ?? ''}`.trim();
}

export function employeeInitials(employe: Pick<DangoteEmploye, 'prenom' | 'nom'> | null | undefined): string {
  if (!employe) return '?';
  return `${(employe.prenom ?? '').charAt(0)}${(employe.nom ?? '').charAt(0)}`.toUpperCase();
}

/** Appel authentifié de l'API Dangote. */
export async function dangoteApi<T = DangoteApiResponse>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
  } catch {
    /* la fonction répondra 401 */
  }

  let response: Response;
  try {
    response = await fetch('/api/dangote', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error('Module Dangote injoignable. Vérifiez votre connexion et réessayez.');
  }

  let body: DangoteApiResponse = {};
  try {
    body = (await response.json()) as DangoteApiResponse;
  } catch {
    if (!response.ok) throw new Error(`Le serveur a répondu ${response.status}.`);
  }

  if (!response.ok || body.ok === false) {
    const error = new Error(body.error ?? body.message ?? `Opération refusée (${response.status}).`) as Error & {
      outcome?: string;
      payload?: DangoteApiResponse;
    };
    error.outcome = body.outcome;
    error.payload = body;
    throw error;
  }

  return body as T;
}

async function rows<T>(
  query: PromiseLike<{ data: unknown; error: DbError | null }>,
): Promise<{ rows: T[]; error: DbError | null }> {
  const { data, error } = await query;
  return { rows: (data as T[] | null) ?? [], error };
}

async function one<T>(
  query: PromiseLike<{ data: unknown; error: DbError | null }>,
): Promise<{ row: T | null; error: DbError | null }> {
  const { data, error } = await query;
  return { row: (data as T | null) ?? null, error };
}

/**
 * Charge tout ce dont les écrans Dangote ont besoin.
 *
 * Les erreurs de schéma ne sont pas masquées : `schemaReady=false` permet
 * d'afficher un bandeau « exécutez supabase-dangote-pro.sql » au lieu d'une
 * page vide incompréhensible.
 */
export async function fetchDangoteDashboard(
  entiteId: string,
  range?: DangoteRange,
): Promise<DangoteDashboard> {
  const empty: DangoteDashboard = {
    parametres: null,
    budget: null,
    employes: [],
    repas: [],
    ledger: [],
    menus: [],
    menuPlats: [],
    categories: [],
    plats: [],
    paiements: [],
    factures: [],
    audit: [],
    stats: null,
    schemaReady: false,
    error: null,
  };
  if (!entiteId) {
    return { ...empty, error: 'Aucune entité Dangote associée à ce compte.' };
  }

  const debut = range?.debut ?? todayIso();
  const fin = range?.fin ?? todayIso();

  const [params, budget, employes, repas, ledger, menus, categories, plats, paiements, factures, audit] = await Promise.all([
    one<DangoteParametres>(
      supabase.from('dangote_parametres').select('*').eq('entite_id', entiteId).maybeSingle(),
    ),
    one<DangoteBudget>(
      supabase.from('dangote_budget').select('*').eq('entite_id', entiteId).maybeSingle(),
    ),
    rows<DangoteEmploye>(
      supabase.from('dangote_employes').select('*').eq('entite_id', entiteId).order('nom', { ascending: true }),
    ),
    rows<DangoteRepas>(
      supabase
        .from('dangote_repas')
        .select('*')
        .eq('entite_id', entiteId)
        .gte('date_jour', debut)
        .lte('date_jour', fin)
        .order('created_at', { ascending: false }),
    ),
    rows<DangoteLedger>(
      supabase
        .from('dangote_credit_ledger')
        .select('*')
        .eq('entite_id', entiteId)
        .order('created_at', { ascending: false })
        .limit(120),
    ),
    rows<DangoteMenu>(
      supabase
        .from('dangote_menus')
        .select('*')
        .eq('entite_id', entiteId)
        .gte('date_jour', shiftDate(todayIso(), -60))
        .lte('date_jour', shiftDate(todayIso(), 30))
        .order('date_jour', { ascending: false }),
    ),
    rows<DangoteCategorie>(
      supabase.from('dangote_categories').select('*').eq('entite_id', entiteId).order('ordre', { ascending: true }),
    ),
    rows<DangotePlat>(
      supabase.from('dangote_plats').select('*').eq('entite_id', entiteId).order('nom', { ascending: true }),
    ),
    rows<DangotePaiement>(
      supabase
        .from('dangote_paiements')
        .select('*')
        .eq('entite_id', entiteId)
        .order('created_at', { ascending: false })
        .limit(40),
    ),
    rows<DangoteFacture>(
      supabase
        .from('dangote_factures')
        .select('*')
        .eq('entite_id', entiteId)
        .order('created_at', { ascending: false })
        .limit(20),
    ),
    rows<DangoteAuditLog>(
      supabase
        .from('dangote_audit_log')
        .select('*')
        .eq('entite_id', entiteId)
        .order('created_at', { ascending: false })
        .limit(60),
    ),
  ]);

  const firstError = params.error ?? budget.error ?? employes.error ?? repas.error
    ?? ledger.error ?? menus.error ?? categories.error ?? plats.error
    ?? paiements.error ?? factures.error ?? audit.error;
  const schemaReady = !isDangoteSchemaMissing(firstError);

  let menuPlats: DangoteMenuPlat[] = [];
  if (menus.rows.length > 0) {
    const menuIds = menus.rows.map((menu) => menu.id);
    const result = await rows<DangoteMenuPlat>(
      supabase.from('dangote_menu_plats').select('menu_id,plat_id,quantite').in('menu_id', menuIds),
    );
    menuPlats = result.rows;
  }

  let stats: DangoteStats | null = null;
  if (schemaReady) {
    const { data, error } = await supabase.rpc('dangote_stats', {
      p_entite_id: entiteId,
      p_debut: debut,
      p_fin: fin,
    });
    if (!error && data) stats = data as DangoteStats;
  }

  return {
    parametres: params.row,
    budget: budget.row,
    employes: employes.rows,
    repas: repas.rows,
    ledger: ledger.rows,
    menus: menus.rows,
    menuPlats,
    categories: categories.rows,
    plats: plats.rows,
    paiements: paiements.rows,
    factures: factures.rows,
    audit: audit.rows,
    stats,
    schemaReady,
    error: schemaReady ? null : 'Module Dangote Pro non installé. Exécutez supabase-dangote-pro.sql dans Supabase.',
  };
}

/** Recharge uniquement les données utiles après une action. */
export async function reloadDangoteDashboard(
  entiteId: string,
  range?: DangoteRange,
): Promise<DangoteDashboard> {
  return fetchDangoteDashboard(entiteId, range);
}

export interface DangoteEmployeePortal {
  employe: DangoteEmploye | null;
  parametres: DangoteParametres | null;
  repas: DangoteRepas[];
  menus: DangoteMenu[];
  menuPlats: DangoteMenuPlat[];
  plats: DangotePlat[];
  categories: DangoteCategorie[];
  schemaReady: boolean;
  error: string | null;
}

/**
 * Portail employé : ne lit que ce que la RLS autorise (sa fiche, ses repas,
 * les menus et le catalogue). Évite de requêter le budget et les autres
 * employés, que l'employé n'a pas le droit de voir.
 */
export async function fetchDangoteEmployeePortal(
  entiteId: string,
  username?: string,
): Promise<DangoteEmployeePortal> {
  const empty: DangoteEmployeePortal = {
    employe: null,
    parametres: null,
    repas: [],
    menus: [],
    menuPlats: [],
    plats: [],
    categories: [],
    schemaReady: false,
    error: null,
  };
  if (!entiteId) return { ...empty, error: 'Aucune entité Dangote associée à ce compte.' };

  const { data: authData } = await supabase.auth.getUser();
  const uid = authData.user?.id ?? null;

  let employe: DangoteEmploye | null = null;
  let lookupError: DbError | null = null;
  if (uid) {
    const result = await one<DangoteEmploye>(
      supabase.from('dangote_employes').select('*').eq('user_id', uid).maybeSingle(),
    );
    employe = result.row;
    lookupError = result.error;
  }
  if (!employe && username) {
    const result = await one<DangoteEmploye>(
      supabase.from('dangote_employes').select('*').eq('entite_id', entiteId).eq('matricule', username).maybeSingle(),
    );
    employe = result.row;
    lookupError = lookupError ?? result.error;
  }

  if (lookupError && isDangoteSchemaMissing(lookupError)) {
    return {
      ...empty,
      error: 'Module Dangote Pro non installé. Exécutez supabase-dangote-pro.sql dans Supabase.',
    };
  }
  if (!employe) {
    return { ...empty, schemaReady: true, error: 'Aucune fiche employé liée à ce compte.' };
  }

  const [params, repas, menus, categories, plats] = await Promise.all([
    one<DangoteParametres>(
      supabase.from('dangote_parametres').select('*').eq('entite_id', entiteId).maybeSingle(),
    ),
    rows<DangoteRepas>(
      supabase
        .from('dangote_repas')
        .select('*')
        .eq('employe_id', employe.id)
        .gte('date_jour', shiftDate(todayIso(), -90))
        .order('created_at', { ascending: false }),
    ),
    rows<DangoteMenu>(
      supabase
        .from('dangote_menus')
        .select('*')
        .eq('entite_id', entiteId)
        .gte('date_jour', shiftDate(todayIso(), -7))
        .lte('date_jour', shiftDate(todayIso(), 7))
        .order('date_jour', { ascending: true }),
    ),
    rows<DangoteCategorie>(
      supabase.from('dangote_categories').select('*').eq('entite_id', entiteId).order('ordre', { ascending: true }),
    ),
    rows<DangotePlat>(
      supabase.from('dangote_plats').select('*').eq('entite_id', entiteId).order('nom', { ascending: true }),
    ),
  ]);

  let menuPlats: DangoteMenuPlat[] = [];
  if (menus.rows.length > 0) {
    const result = await rows<DangoteMenuPlat>(
      supabase
        .from('dangote_menu_plats')
        .select('menu_id,plat_id,quantite')
        .in('menu_id', menus.rows.map((menu) => menu.id)),
    );
    menuPlats = result.rows;
  }

  const firstError = params.error ?? repas.error ?? menus.error
    ?? categories.error ?? plats.error;
  const schemaReady = !isDangoteSchemaMissing(firstError);

  return {
    employe,
    parametres: params.row,
    repas: repas.rows,
    menus: menus.rows,
    menuPlats,
    plats: plats.rows,
    categories: categories.rows,
    schemaReady,
    error: schemaReady ? null : 'Module Dangote Pro non installé. Exécutez supabase-dangote-pro.sql dans Supabase.',
  };
}

export interface DangoteEmployeeHistory {
  repas: DangoteRepas[];
  entrees: DangoteEntree[];
  error: string | null;
}

export async function fetchDangoteEmployeeHistory(
  entiteId: string,
  employeId: string,
): Promise<DangoteEmployeeHistory> {
  const [repas, entrees] = await Promise.all([
    rows<DangoteRepas>(
      supabase
        .from('dangote_repas')
        .select('*')
        .eq('entite_id', entiteId)
        .eq('employe_id', employeId)
        .order('date_jour', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(5000),
    ),
    rows<DangoteEntree>(
      supabase
        .from('dangote_entrees')
        .select('*')
        .eq('entite_id', entiteId)
        .eq('employe_id', employeId)
        .order('date_jour', { ascending: false })
        .limit(5000),
    ),
  ]);

  const error = repas.error ?? entrees.error;
  if (error) {
    return {
      repas: [],
      entrees: [],
      error: isDangoteSchemaMissing(error)
        ? 'Module Dangote Pro non installé. Exécutez supabase-dangote-bon-20.sql dans Supabase.'
        : error.message ?? 'Impossible de charger l’historique.',
    };
  }

  return { repas: repas.rows, entrees: entrees.rows, error: null };
}

export interface DangoteScanHistoryEmploye {
  id: string;
  matricule: string;
  nom: string;
  prenom: string;
  service: string | null;
  poste: string | null;
  repas_restants: number;
}

export interface DangoteScanHistoryRepas {
  id: string;
  date_jour: string;
  type_repas: 'standard' | 'premium';
  prix: number;
  statut: 'valide' | 'annule';
  created_at: string;
  reference: string | null;
}

export interface DangoteScanHistoryEntree {
  id: string;
  date_jour: string;
  statut: 'en_attente' | 'consomme';
  scanne_le: string;
  scanne_par_username: string | null;
  consomme_le: string | null;
}

export interface DangoteScanHistoryResult {
  employe: DangoteScanHistoryEmploye;
  repas: DangoteScanHistoryRepas[];
  entrees: DangoteScanHistoryEntree[];
}

export async function fetchDangoteScanHistory(
  entiteId: string,
  params: { employeId?: string; code?: string },
): Promise<DangoteScanHistoryResult> {
  const result = await dangoteApi<DangoteScanHistoryResult & DangoteApiResponse>('employee.scanHistory', {
    entiteId,
    employeId: params.employeId,
    code: params.code,
  });
  return {
    employe: result.employe,
    repas: result.repas ?? [],
    entrees: result.entrees ?? [],
  };
}

export interface DangoteControlHistory {
  audit: DangoteAuditLog[];
  entrees: DangoteEntree[];
  repas: DangoteRepas[];
  error: string | null;
}

/**
 * Journal global de suivi : combine les scans d'entrée, les validations /
 * annulations de repas et les actions administratives. Le journal d'audit
 * seul ne contient pas les scans et validations courants.
 */
export async function fetchDangoteControlHistory(
  entiteId: string,
  debut: string,
  fin: string,
  includeAudit = true,
): Promise<DangoteControlHistory> {
  if (!entiteId) {
    return {
      audit: [],
      entrees: [],
      repas: [],
      error: 'Aucune entité Dangote associée à ce compte.',
    };
  }

  const [audit, entrees, repas] = await Promise.all([
    includeAudit
      ? rows<DangoteAuditLog>(
        supabase
          .from('dangote_audit_log')
          .select('*')
          .eq('entite_id', entiteId)
          .gte('created_at', `${debut}T00:00:00`)
          .lte('created_at', `${fin}T23:59:59.999`)
          .order('created_at', { ascending: false })
          .limit(2000),
      )
      : Promise.resolve({ rows: [] as DangoteAuditLog[], error: null }),
    rows<DangoteEntree>(
      supabase
        .from('dangote_entrees')
        .select('*')
        .eq('entite_id', entiteId)
        .gte('date_jour', debut)
        .lte('date_jour', fin)
        .order('scanne_le', { ascending: false })
        .limit(3000),
    ),
    rows<DangoteRepas>(
      supabase
        .from('dangote_repas')
        .select('*')
        .eq('entite_id', entiteId)
        .gte('date_jour', debut)
        .lte('date_jour', fin)
        .order('created_at', { ascending: false })
        .limit(3000),
    ),
  ]);

  const error = audit.error ?? entrees.error ?? repas.error;
  if (error) {
    return {
      audit: [],
      entrees: [],
      repas: [],
      error: isDangoteSchemaMissing(error)
        ? 'Module Dangote Pro non installé. Exécutez supabase-dangote-bon-20.sql dans Supabase.'
        : error.message ?? 'Impossible de charger le suivi et contrôle.',
    };
  }

  return { audit: audit.rows, entrees: entrees.rows, repas: repas.rows, error: null };
}

export function dangoteEmployeeHistoryCsvLines(
  employe: Pick<DangoteEmploye, 'nom' | 'prenom' | 'matricule' | 'service'>,
  repas: DangoteRepas[],
  entrees: DangoteEntree[],
): string[][] {
  const entryByDate = new Map(entrees.map((entree) => [entree.date_jour, entree]));
  const valides = repas.filter((item) => item.statut === 'valide');
  const totalValides = valides.length;
  const validesParMois = new Map<string, number>();
  for (const item of valides) {
    const month = item.date_jour.slice(0, 7);
    validesParMois.set(month, (validesParMois.get(month) ?? 0) + 1);
  }

  const lines: string[][] = [[
    'Nom',
    'Prénom',
    'Matricule',
    'Service',
    'Mois',
    'Mois (libellé)',
    'Date',
    'Heure',
    'Type',
    'Prix',
    'Subvention',
    'Retenue',
    'Statut',
    'Référence',
    'Entrée scannée le',
    'Entrée scannée par',
    'Validé par',
    'Annulé le',
    'Motif annulation',
    'Repas validés du mois',
    'Total repas validés',
  ]];

  for (const item of repas) {
    const month = item.date_jour.slice(0, 7);
    const entry = entryByDate.get(item.date_jour);
    lines.push([
      employe.nom,
      employe.prenom,
      employe.matricule,
      employe.service ?? '',
      month,
      historyMonthLabel(month),
      item.date_jour,
      formatTimeFr(item.created_at),
      item.type_repas === 'premium' ? 'Premium' : 'Standard',
      String(item.prix),
      String(item.subvention_appliquee),
      String(item.retenue_salaire),
      item.statut === 'valide' ? 'Validé' : 'Annulé',
      item.reference ?? '',
      entry?.scanne_le ? formatDateTimeFr(entry.scanne_le) : '',
      entry?.scanne_par_username ?? '',
      item.superviseur_username ?? '',
      item.annule_le ? formatDateTimeFr(item.annule_le) : '',
      item.motif_annulation ?? '',
      String(validesParMois.get(month) ?? 0),
      String(totalValides),
    ]);
  }

  return lines;
}

export function downloadCsv(filename: string, lines: string[][]): void {
  const escape = (value: unknown) => {
    const text = String(value ?? '');
    return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const content = lines.map((line) => line.map(escape).join(';')).join('\r\n');
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function statutRepasLabel(statut: string): string {
  return statut === 'annule' ? 'Annulé' : 'Validé';
}

export function moyenPaiementLabel(methode: string): string {
  switch (methode) {
    case 'wave': return 'Wave';
    case 'mobile_money': return 'Orange Money';
    case 'card': return 'Carte bancaire';
    case 'cash': return 'Espèces';
    case 'virement': return 'Virement';
    default: return methode;
  }
}

export function statutPaiementLabel(statut: string): string {
  switch (statut) {
    case 'paid': return 'Payé';
    case 'failed': return 'Échoué';
    case 'cancelled': return 'Annulé';
    default: return 'En attente';
  }
}

// ---------------------------------------------------------------------------
// Import d'employés
// ---------------------------------------------------------------------------

export interface DangoteImportRow {
  matricule: string;
  nom: string;
  prenom: string;
  telephone?: string | null;
  photo_url?: string | null;
}

export interface DangoteImportSummary {
  ok: boolean;
  imported: number;
  skipped: number;
  failed: number;
  errors: string[];
}

/**
 * Importe des employés via l'API Dangote (`employee.create`), qui applique les
 * contrôles de rôle, génère le QR token et journalise chaque création.
 * Un matricule déjà présent est compté comme ignoré, pas comme une erreur.
 */
export async function importEmployees(
  entiteId: string,
  employees: DangoteImportRow[],
): Promise<DangoteImportSummary> {
  const summary: DangoteImportSummary = {
    ok: true,
    imported: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  for (const row of employees) {
    const matricule = (row.matricule ?? '').trim();
    const nom = (row.nom ?? '').trim();
    const prenom = (row.prenom ?? '').trim();

    if (!matricule || !nom || !prenom) {
      summary.failed += 1;
      summary.errors.push(`${matricule || '(sans matricule)'} : matricule, nom et prénom sont obligatoires.`);
      continue;
    }

    try {
      await dangoteApi('employee.create', {
        entiteId,
        matricule,
        nom,
        prenom,
        telephone: row.telephone?.trim() || null,
        photoUrl: row.photo_url?.trim() || null,
      });
      summary.imported += 1;
    } catch (err) {
      const message = (err as Error).message ?? 'Erreur inconnue.';
      if (/déjà|deja|Matricule ou QR/i.test(message)) {
        summary.skipped += 1;
      } else {
        summary.failed += 1;
        summary.errors.push(`${matricule} : ${message}`);
      }
    }
  }

  summary.ok = summary.failed === 0;
  return summary;
}

// ---------------------------------------------------------------------------
// Recharge du budget entreprise (SycaPay)
// ---------------------------------------------------------------------------

export type DangoteDepositMethod = 'wave' | 'mobile_money' | 'card';

export interface DangoteDeepLink {
  app: string;
  url: string;
}

export interface DangoteDepositInitiation {
  reference: string;
  montant: number;
  methode: DangoteDepositMethod;
  redirectUrl?: string | null;
  qrCode?: string | null;
  deepLinks?: DangoteDeepLink[] | null;
  checkoutUrl?: string | null;
  validFor?: { endDateTime?: string } | null;
  transactionId?: string | null;
}

export interface DangoteDepositStatus {
  reference: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'unknown' | string;
  montant?: number | null;
  solde?: number | null;
  providerStatus?: string | null;
  providerError?: string | null;
  settledAt?: string | null;
  message?: string | null;
}

export type RechargePreparation =
  | {
      ok: true;
      montant: number;
      methode: 'wave' | 'mobile_money';
      telephone: string;
    }
  | { ok: false; error: string };

/** Valide une recharge de budget avant d'appeler la passerelle. */
export function preparerRechargeBudget(
  amount: number | string,
  method: string,
  phone: string,
): RechargePreparation {
  const montant = Math.floor(Number(amount));
  if (!Number.isFinite(montant) || montant < 100) {
    return { ok: false, error: 'Montant invalide : minimum 100 FCFA.' };
  }
  if (method !== 'wave' && method !== 'mobile_money') {
    return { ok: false, error: 'Moyen de paiement invalide.' };
  }
  if (!isValidSnPhone(phone)) {
    return { ok: false, error: 'Numéro sénégalais invalide (77, 78, 76, 75, 70…).' };
  }
  return {
    ok: true,
    montant,
    methode: method,
    telephone: normalizeSnPhone(phone),
  };
}

/** Ouvre un dépôt de budget côté serveur : la ligne reste `pending` jusqu'au webhook. */
export async function initierDepotBudget(
  entiteId: string,
  montant: number,
  methode: DangoteDepositMethod,
  telephone?: string,
): Promise<DangoteDepositInitiation> {
  return dangoteApi<DangoteDepositInitiation & DangoteApiResponse>('deposit.initiate', {
    entiteId,
    montant,
    methode,
    telephone: telephone ?? null,
  });
}

/** Interroge l'état d'un dépôt et solde le budget si le prestataire a confirmé. */
export async function statutDepotBudget(
  entiteId: string,
  reference: string,
): Promise<DangoteDepositStatus> {
  return dangoteApi<DangoteDepositStatus & DangoteApiResponse>('deposit.status', {
    entiteId,
    reference,
  });
}
