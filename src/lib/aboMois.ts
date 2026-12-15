/**
 * Abonnement par mois : sélection de plusieurs mois consécutifs à payer
 * en une seule opération (le « paiement en 2 fois » — l'année scolaire
 * peut être réglée tranche par tranche).
 *
 * Règles :
 * - Un mois civil n'est couvert que si l'abonnement couvre toute la période,
 *   du premier au dernier instant du mois. Un abonnement qui commence ou finit
 *   en cours de mois ne marque donc pas ce mois entier comme payé ;
 * - le montant vient TOUJOURS de la formule du cycle de la classe de
 *   l'enfant (référentiel schoolCycles), jamais d'une entrée du parent ;
 * - les mois sélectionnés doivent être consécutifs : ils forment un
 *   seul abonnement (start = 1er du premier mois, end = 1er du mois
 *   suivant le dernier mois couvert) réglé par UN seul paiement.
 *   Des périodes distinctes peuvent se chevaucher ; la base interdit
 *   seulement deux périodes avec le même début exact pour un enfant.
 */
import type { Subscription } from '@/types/menu';

export type MoisCle = string; // 'yyyy-MM'

const MOIS_NOMS: string[] = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

/** Clé du mois d'une date ISO (yyyy-MM, -1 si illisible). */
export function cleMois(iso: string | Date | null | undefined): MoisCle | null {
  if (!iso) return null;
  const d = iso instanceof Date ? iso : new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** « Octobre 2026 » à partir de la clé ; — sinon. */
export function labelMois(yyyyMM: MoisCle | null | undefined): string {
  const m = /^(\d{4})-(\d{2})$/.exec(yyyyMM ?? '');
  if (!m) return '—';
  return `${MOIS_NOMS[Number(m[2]) - 1] ?? '—'} ${m[1]}`;
}

/**
 * Premier mois payable : jamais avant le mois courant.
 * Au 15/12/2026, la liste commence à décembre 2026 (pas novembre).
 * Un compte créé plus tard commence au mois de sa création.
 */
export function premierMoisPayable(
  creationIso: string | Date | null | undefined,
  now: Date = new Date(),
): MoisCle {
  const courant = cleMois(now) as MoisCle;
  const creation = cleMois(creationIso);
  return creation && creation > courant ? creation : courant;
}

/** ISO du 1er jour du mois (UTC) — Dakar = GMT. */
export function debutDeMoisIso(yyyyMM: MoisCle): string {
  const m = /^(\d{4})-(\d{2})$/.exec(yyyyMM);
  if (!m) throw new Error('Mois invalide');
  return `${m[1]}-${m[2]}-01T00:00:00Z`;
}

/** Incrémente la clé de n mois (peut passer une année). */
export function moisSuivant(yyyyMM: MoisCle, n: number): MoisCle {
  const m = /^(\d{4})-(\d{2})$/.exec(yyyyMM);
  if (!m) throw new Error('Mois invalide');
  const d = new Date(`${yyyyMM}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return cleMois(d) as MoisCle;
}

/**
 * Liste des N prochains mois. À partir de novembre 2026, octobre 2026 ne doit plus
 * être proposé même si l'utilisateur consulte l'application dans ce mois.
 */
export function prochainsMois(n: number, now: Date = new Date(), minimum = '2026-11'): { cle: MoisCle; label: string }[] {
  const out: { cle: MoisCle; label: string }[] = [];
  const courant = cleMois(now) as MoisCle;
  const base = courant < minimum ? minimum : courant;
  for (let i = 0; i < n; i += 1) {
    const cle = moisSuivant(base, i);
    out.push({ cle, label: labelMois(cle) });
  }
  return out;
}

/** Vrai si l'abonnement couvre le mois civil complet, pas seulement quelques jours. */
export function abonnementCouvreMois(sub: Pick<Subscription, 'startDate' | 'endDate' | 'status'>, yyyyMM: MoisCle): boolean {
  if (sub.status === 'cancelled') return false;
  const debut = new Date(`${yyyyMM}-01T00:00:00Z`).getTime();
  const fin = new Date(debutDeMoisIso(moisSuivant(yyyyMM, 1))).getTime();
  const s = new Date(sub.startDate).getTime();
  const e = new Date(sub.endDate).getTime();
  if (![debut, fin, s, e].every(Number.isFinite)) return false;
  return s <= debut && e >= fin - 1;
}

/**
 * Nombre de mois civils couverts par une période (au moins 1).
 *
 * Les abonnements multi-mois sont réservés du 1er d'un mois au 1er du mois
 * suivant le dernier mois choisi : la différence de clés `yyyy-MM` donne donc
 * exactement le nombre de mois payés (Novembre → Janvier = 2 mois).
 */
export function nombreDeMoisPeriode(startIso: string, endIso: string): number {
  const debut = cleMois(startIso);
  const fin = cleMois(endIso);
  if (!debut || !fin) return 1;
  const [anneeDebut, moisDebut] = debut.split('-').map(Number);
  const [anneeFin, moisFin] = fin.split('-').map(Number);
  const mois = (anneeFin - anneeDebut) * 12 + (moisFin - moisDebut);
  return Number.isFinite(mois) && mois > 0 ? mois : 1;
}

/** Quota de repas d'une période : quota mensuel × nombre de mois couverts. */
export function quotaPourPeriode(quotaMensuel: number, startIso: string, endIso: string): number {
  const mensuel = Math.max(0, Math.floor(Number(quotaMensuel) || 0));
  return mensuel * nombreDeMoisPeriode(startIso, endIso);
}

/** Ensemble des mois couverts par les abonnements de l'enfant. */
export function moisCouverts(subs: Pick<Subscription, 'startDate' | 'endDate' | 'status'>[]): Set<MoisCle> {
  const set = new Set<MoisCle>();
  subs.forEach((s) => {
    // Parcours des limites de mois concernés : du mois de début au mois de fin.
    const debut = cleMois(s.startDate);
    const fin = cleMois(s.endDate);
    if (!debut || !fin) return;
    let cur = debut;
    let garde = 0;
    while (garde < 24 && cur <= fin) {
      if (abonnementCouvreMois(s, cur)) set.add(cur);
      cur = moisSuivant(cur, 1);
      garde += 1;
    }
  });
  return set;
}

/** Les mois sélectionnés sont-ils consécutifs ? */
export function selectionConsecutive(mois: MoisCle[]): boolean {
  if (mois.length <= 1) return true;
  const tries = [...new Set(mois)].sort();
  for (let i = 1; i < tries.length; i += 1) {
    if (moisSuivant(tries[i - 1], 1) !== tries[i]) return false;
  }
  return true;
}

export type EtatMois = 'paye' | 'attente' | 'libre';

export interface MoisAvecEtat {
  cle: MoisCle;
  label: string;
  etat: EtatMois;
  /** Abonnement « en attente » qui verrouille le mois (annulable par le parent). */
  attenteSubId: string | null;
}

/**
 * État de chaque mois proposé au paiement :
 * - « payé »    : couvert par un abonnement réglé (un paiement PAYÉ le lie) ;
 * - « attente » : couvert par un abonnement en attente (tentative non conclue
 *   — le mois reste verrouillé, mais le parent peut libérer la réservation
 *   d'un clic ;
 * - « libre »   : disponible pour un nouveau paiement.
 * Un abonnement réglé couvre TOUS les mois de son intervalle (paiement unique
 * pour N mois consécutifs) : ces mois sont tous « payé ».
 */
export function etatMoisPourAbonnements(
  subs: (Pick<Subscription, 'id' | 'startDate' | 'endDate' | 'status'>)[],
  paidSubIds: ReadonlySet<string>,
  offered: { cle: MoisCle; label: string }[],
): MoisAvecEtat[] {
  return offered.map((m) => {
    const couvrants = subs.filter((s) => abonnementCouvreMois(s, m.cle));
    const regle = couvrants.find((s) => paidSubIds.has(s.id));
    if (regle) return { cle: m.cle, label: m.label, etat: 'paye' as EtatMois, attenteSubId: null };
    const enAttente = couvrants[0] ?? null;
    return enAttente
      ? { cle: m.cle, label: m.label, etat: 'attente' as EtatMois, attenteSubId: enAttente.id }
      : { cle: m.cle, label: m.label, etat: 'libre' as EtatMois, attenteSubId: null };
  });
}

/**
 * État des mois pour un paiement MULTI-ENFANTS.
 *
 * Un paiement groupé couvre tous les enfants sélectionnés : un mois ne peut
 * donc être proposé que s'il est libre pour chacun d'eux, et il n'est « payé »
 * que si TOUS sont couverts par un abonnement réglé. Sinon le mois est
 * « partiel » (certains enfants couverts, d'autres non) : le parent doit
 * décocher l'enfant déjà couvert pour régler l'autre, jamais payer deux fois
 * le même mois.
 */
export type EtatMoisGroupe = EtatMois | 'partiel';

export interface MoisAvecEtatGroupe {
  cle: MoisCle;
  label: string;
  etat: EtatMoisGroupe;
  /** Réservations non soldées à libérer pour rouvrir le mois (tous enfants). */
  attenteSubIds: string[];
}

export function etatMoisMultiEnfants(
  subsParEnfant: (Pick<Subscription, 'id' | 'startDate' | 'endDate' | 'status'>[])[],
  paidSubIds: ReadonlySet<string>,
  offered: { cle: MoisCle; label: string }[],
): MoisAvecEtatGroupe[] {
  const parEnfant = subsParEnfant.map((subs) => etatMoisPourAbonnements(subs, paidSubIds, offered));
  return offered.map((m, i) => {
    const etats = parEnfant.map((liste) => liste[i]);
    // Aucun enfant sélectionné : tout est payable.
    if (etats.length === 0 || etats.every((e) => e.etat === 'libre')) {
      return { cle: m.cle, label: m.label, etat: 'libre' as EtatMoisGroupe, attenteSubIds: [] };
    }
    if (etats.every((e) => e.etat === 'paye')) {
      return { cle: m.cle, label: m.label, etat: 'paye' as EtatMoisGroupe, attenteSubIds: [] };
    }
    if (etats.every((e) => e.etat === 'attente')) {
      const ids = etats
        .map((e) => e.attenteSubId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
      return { cle: m.cle, label: m.label, etat: 'attente' as EtatMoisGroupe, attenteSubIds: Array.from(new Set(ids)) };
    }
    // Mélange payé/libre ou payé/attente : payer d'un coup débiterait deux
    // fois un enfant déjà couvert.
    return { cle: m.cle, label: m.label, etat: 'partiel' as EtatMoisGroupe, attenteSubIds: [] };
  });
}
