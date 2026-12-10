import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Download,
  Loader2,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  downloadCsv,
  employeeName,
  fetchDangoteControlHistory,
  formatDateFr,
  formatMoney,
  formatTimeFr,
  shiftDate,
  todayIso,
  type DangoteControlHistory,
} from '@/lib/dangote';
import type {
  DangoteAuditLog,
  DangoteEmploye,
  DangoteEntree,
  DangoteRepas,
} from '@/types/dangote';
import {
  EmptyState,
  Field,
  inputClass,
  LoadingState,
  Panel,
  primaryButtonClass,
  SchemaBanner,
  secondaryButtonClass,
  StatCard,
  StatusBadge,
} from '@/components/dangote/DangoteUI';

type EventCategory = 'entree' | 'repas' | 'action';
type CategoryFilter = 'all' | EventCategory;
type BadgeTone = 'slate' | 'green' | 'amber' | 'red' | 'blue';

interface ControlEvent {
  id: string;
  at: string;
  category: EventCategory;
  title: string;
  tone: BadgeTone;
  target: string;
  actor: string;
  detail: string;
  search: string;
}

interface Props {
  entiteId: string;
  employes: DangoteEmploye[];
  devise?: string;
  showAudit?: boolean;
}

const PAGE_SIZE = 40;

const ACTION_LABELS: Record<string, string> = {
  'employe.create': 'Employé créé',
  'employe.update': 'Employé modifié',
  'employe.pin.reset': 'Code PIN réinitialisé',
  'employe.pin.reset_bulk': 'Codes PIN réinitialisés',
  'employe.activer': 'Employé réactivé',
  'employe.desactiver': 'Employé désactivé',
  'agent.credentials.update': 'Identifiants agent modifiés',
  'menu.save': 'Menu enregistré',
  'menu.delete': 'Menu supprimé',
  'plat.create': 'Plat créé',
  'plat.update': 'Plat modifié',
  'plat.delete': 'Plat supprimé',
  'categorie.create': 'Catégorie créée',
  'categorie.update': 'Catégorie modifiée',
  'parametres.update': 'Paramètres modifiés',
  'facture.generate': 'Facture générée',
};

const CATEGORY_LABELS: Record<EventCategory, string> = {
  entree: 'Entrée',
  repas: 'Repas',
  action: 'Administration',
};

const CATEGORY_TONES: Record<EventCategory, BadgeTone> = {
  entree: 'blue',
  repas: 'green',
  action: 'slate',
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, ' ');
}

function actionTone(action: string): BadgeTone {
  if (/delete|annul|desactiv|reset|supprim/i.test(action)) return 'red';
  if (/update|save|create|generate|modif/i.test(action)) return 'amber';
  return 'blue';
}

function detailValue(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (Array.isArray(value)) return value.map(detailValue).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function auditDetail(details: Record<string, unknown> | null): string {
  if (!details) return '—';
  const rows = Object.entries(details)
    .filter(([key]) => !/password|mot_de_passe|pin|hash|token|secret/i.test(key))
    .slice(0, 4)
    .map(([key, value]) => `${key.replace(/_/g, ' ')} : ${detailValue(value)}`);
  return rows.length > 0 ? rows.join(' · ') : '—';
}

function employeeLabel(employe: DangoteEmploye | undefined): string {
  if (!employe) return 'Employé inconnu';
  return `${employeeName(employe)} · ${employe.matricule}`;
}

function buildEvents(
  data: DangoteControlHistory,
  employes: DangoteEmploye[],
  devise: string,
): ControlEvent[] {
  const byId = new Map(employes.map((employe) => [employe.id, employe]));
  const events: ControlEvent[] = [];

  const targetFor = (employeId: string) => employeeLabel(byId.get(employeId));

  for (const entree of data.entrees as DangoteEntree[]) {
    const target = targetFor(entree.employe_id);
    const actor = entree.scanne_par_username ?? 'Agent Dangote';
    const consumed = entree.statut === 'consomme';
    const detail = consumed
      ? `Entrée consommée${entree.consomme_par_username ? ` par ${entree.consomme_par_username}` : ''}`
      : 'Entrée en attente de validation MIAM’S';
    events.push({
      id: `entree:${entree.id}`,
      at: entree.scanne_le,
      category: 'entree',
      title: consumed ? 'Entrée consommée' : 'Entrée scannée',
      tone: consumed ? 'green' : 'blue',
      target,
      actor,
      detail,
      search: `${target} ${actor} ${detail} entrée scan`.toLowerCase(),
    });
  }

  for (const repas of data.repas as DangoteRepas[]) {
    const target = targetFor(repas.employe_id);
    const actor = repas.superviseur_username ?? "Agent MIAM'S";
    const type = repas.type_repas === 'premium' ? 'Premium' : 'Standard';
    const detail = `${type} · ${formatMoney(repas.prix, devise)} · subvention ${formatMoney(
      repas.subvention_appliquee,
      devise,
    )} · retenue ${formatMoney(repas.retenue_salaire, devise)}`;
    events.push({
      id: `repas:${repas.id}:validation`,
      at: repas.created_at,
      category: 'repas',
      title: repas.statut === 'annule' ? 'Repas validé puis annulé' : 'Repas validé',
      tone: repas.statut === 'annule' ? 'amber' : 'green',
      target,
      actor,
      detail,
      search: `${target} ${actor} ${detail} repas validé`.toLowerCase(),
    });

    if (repas.statut === 'annule') {
      const cancelActor = repas.annule_par ?? actor;
      const cancelDetail = [
        `${type} · ${formatMoney(repas.prix, devise)}`,
        repas.motif_annulation ? `Motif : ${repas.motif_annulation}` : null,
      ].filter(Boolean).join(' · ');
      events.push({
        id: `repas:${repas.id}:annulation`,
        at: repas.annule_le ?? repas.created_at,
        category: 'repas',
        title: 'Repas annulé',
        tone: 'red',
        target,
        actor: cancelActor,
        detail: cancelDetail,
        search: `${target} ${cancelActor} ${cancelDetail} repas annulé`.toLowerCase(),
      });
    }
  }

  for (const audit of data.audit as DangoteAuditLog[]) {
    const actor = audit.acteur_username ?? 'Système';
    const linkedEmployee = audit.cible_id ? byId.get(audit.cible_id) : undefined;
    const target = linkedEmployee
      ? employeeLabel(linkedEmployee)
      : audit.cible_type
        ? `${audit.cible_type}${audit.cible_id ? ` · ${audit.cible_id.slice(0, 8)}` : ''}`
        : '—';
    const detail = auditDetail(audit.details);
    events.push({
      id: `audit:${audit.id}`,
      at: audit.created_at,
      category: 'action',
      title: actionLabel(audit.action),
      tone: actionTone(audit.action),
      target,
      actor,
      detail,
      search: `${target} ${actor} ${detail} ${audit.action} administration`.toLowerCase(),
    });
  }

  return events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

const DangoteControlHistoryPanel = ({ entiteId, employes, devise = 'FCFA', showAudit = true }: Props) => {
  const [data, setData] = useState<DangoteControlHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [debut, setDebut] = useState(shiftDate(todayIso(), -30));
  const [fin, setFin] = useState(todayIso());
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    if (!debut || !fin) {
      setLoading(false);
      return;
    }
    if (debut > fin) {
      setError('La date de début doit précéder la date de fin.');
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await fetchDangoteControlHistory(entiteId, debut, fin, showAudit);
    setData(result);
    setError(result.error);
    setLoading(false);
  }, [debut, entiteId, fin, showAudit]);

  useEffect(() => {
    void load();
  }, [load]);

  const events = useMemo(
    () => buildEvents(data ?? { audit: [], entrees: [], repas: [], error: null }, employes, devise),
    [data, employes, devise],
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return events.filter((event) => {
      if (category !== 'all' && event.category !== category) return false;
      if (needle && !event.search.includes(needle)) return false;
      return true;
    });
  }, [events, category, search]);

  useEffect(() => {
    setPage(1);
  }, [category, search, debut, fin]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const scans = events.filter((event) => event.category === 'entree').length;
  const repasValides = (data?.repas ?? []).filter((repas) => repas.statut === 'valide').length;
  const repasAnnules = (data?.repas ?? []).filter((repas) => repas.statut === 'annule').length;

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.info('Aucun événement à exporter.');
      return;
    }
    const lines: string[][] = [[
      'Date',
      'Heure',
      'Catégorie',
      'Événement',
      'Employé / cible',
      'Acteur',
      'Détail',
    ]];
    for (const event of filtered) {
      lines.push([
        formatDateFr(event.at),
        formatTimeFr(event.at),
        CATEGORY_LABELS[event.category],
        event.title,
        event.target,
        event.actor,
        event.detail,
      ]);
    }
    downloadCsv(`dangote-suivi-controle-${debut}_${fin}.csv`, lines);
    toast.success(`${filtered.length} événement(s) exporté(s).`);
  };

  return (
    <div className="space-y-4">
      <Panel
        title="Période de suivi"
        description={
          showAudit
            ? 'Scans d’entrée, validations / annulations de repas et actions administratives.'
            : 'Scans d’entrée, validations et annulations de repas.'
        }
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Du">
              <input
                type="date"
                className={`${inputClass} w-40`}
                value={debut}
                onChange={(event) => setDebut(event.target.value)}
              />
            </Field>
            <Field label="Au">
              <input
                type="date"
                className={`${inputClass} w-40`}
                value={fin}
                onChange={(event) => setFin(event.target.value)}
              />
            </Field>
            <button className={primaryButtonClass} onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Actualiser
            </button>
            <button className={secondaryButtonClass} onClick={exportCsv} disabled={filtered.length === 0}>
              <Download className="h-4 w-4" /> Export CSV
            </button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Événements"
            value={events.length}
            hint={`${filtered.length} affiché(s) avec les filtres`}
            icon={<CalendarDays className="h-5 w-5" />}
          />
          <StatCard
            label="Entrées scannées"
            value={scans}
            hint="1er scan — aucun débit"
            tone="blue"
            icon={<ScanLine className="h-5 w-5" />}
          />
          <StatCard
            label="Repas validés"
            value={repasValides}
            hint={`${repasAnnules} annulation(s)`}
            tone="green"
            icon={<UtensilsCrossed className="h-5 w-5" />}
          />
          {showAudit ? (
            <StatCard
              label="Actions administratives"
              value={(data?.audit ?? []).length}
              hint="Créations, modifications, paramètres"
              tone="amber"
              icon={<ShieldCheck className="h-5 w-5" />}
            />
          ) : (
            <StatCard
              label="Repas annulés"
              value={repasAnnules}
              hint="Carte et budget recrédités"
              tone="red"
              icon={<XCircle className="h-5 w-5" />}
            />
          )}
        </div>
      </Panel>

      <SchemaBanner message={error} />

      <Panel
        title="Suivi & contrôle"
        description={
          showAudit
            ? 'Journal chronologique consolidé pour la RH et le comptoir MIAM’S.'
            : 'Journal chronologique des entrées et des repas du comptoir MIAM’S.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${inputClass} w-64 pl-9`}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Employé, acteur, référence…"
              />
            </div>
            <select
              className={`${inputClass} w-44`}
              value={category}
              onChange={(event) => setCategory(event.target.value as CategoryFilter)}
            >
              <option value="all">Tous les événements</option>
              <option value="entree">Entrées</option>
              <option value="repas">Repas</option>
              {showAudit ? <option value="action">Administration</option> : null}
            </select>
          </div>
        }
      >
        {loading && !data ? (
          <LoadingState label="Chargement du suivi et contrôle…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="Aucun événement sur la période"
            description="Modifiez la période ou les filtres pour élargir la recherche."
          />
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Date / heure</th>
                    <th className="px-3 py-2">Catégorie</th>
                    <th className="px-3 py-2">Événement</th>
                    <th className="px-3 py-2">Employé / cible</th>
                    <th className="px-3 py-2">Acteur</th>
                    <th className="px-3 py-2">Détail</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((event) => (
                    <tr key={event.id} className="border-t border-slate-100 align-top">
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">
                        {formatDateFr(event.at)}
                        <span className="block text-xs text-slate-400">{formatTimeFr(event.at)}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge tone={CATEGORY_TONES[event.category]}>
                          {CATEGORY_LABELS[event.category]}
                        </StatusBadge>
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge tone={event.tone}>{event.title}</StatusBadge>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-bold text-slate-700">{event.target}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-600">{event.actor}</td>
                      <td className="max-w-[320px] px-3 py-2.5 text-xs leading-relaxed text-slate-500">
                        {event.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <p>
                {filtered.length} événement(s) · page {safePage}/{totalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  className={secondaryButtonClass}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={safePage <= 1}
                >
                  Précédent
                </button>
                <button
                  className={secondaryButtonClass}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  disabled={safePage >= totalPages}
                >
                  Suivant
                </button>
              </div>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};

export default DangoteControlHistoryPanel;
