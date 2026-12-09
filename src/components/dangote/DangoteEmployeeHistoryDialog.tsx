import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Download, History, Loader2, Receipt, RefreshCw, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import type { DangoteEmploye, DangoteEntree, DangoteRepas } from '@/types/dangote';
import {
  dangoteEmployeeHistoryCsvLines,
  downloadCsv,
  employeeName,
  fetchDangoteEmployeeHistory,
  formatDateFr,
  formatDateTimeFr,
  formatMoney,
  formatTimeFr,
  historyMonthLabel,
  num,
  todayIso,
} from '@/lib/dangote';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  EmptyState,
  Field,
  StatCard,
  StatusBadge,
  inputClass,
  secondaryButtonClass,
  selectClass,
} from '@/components/dangote/DangoteUI';

const PAGE_SIZE = 25;

type TypeFilter = 'all' | 'standard' | 'premium';
type StatutFilter = 'all' | 'valide' | 'annule';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employe: DangoteEmploye | null;
  devise: string;
}

const DangoteEmployeeHistoryDialog = ({ open, onOpenChange, employe, devise }: Props) => {
  const [repas, setRepas] = useState<DangoteRepas[]>([]);
  const [entrees, setEntrees] = useState<DangoteEntree[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statutFilter, setStatutFilter] = useState<StatutFilter>('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!open || !employe) return;
    let active = true;
    setLoading(true);
    setError(null);
    setFrom('');
    setTo('');
    setTypeFilter('all');
    setStatutFilter('all');
    setPage(1);
    fetchDangoteEmployeeHistory(employe.entite_id, employe.id)
      .then((result) => {
        if (!active) return;
        setRepas(result.repas);
        setEntrees(result.entrees);
        setError(result.error);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Impossible de charger l’historique.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, employe]);

  useEffect(() => {
    setPage(1);
  }, [from, to, typeFilter, statutFilter]);

  const entryByDate = useMemo(() => new Map(entrees.map((entree) => [entree.date_jour, entree])), [entrees]);

  const filtered = useMemo(
    () => repas.filter((item) => {
      if (from && item.date_jour < from) return false;
      if (to && item.date_jour > to) return false;
      if (typeFilter !== 'all' && item.type_repas !== typeFilter) return false;
      if (statutFilter !== 'all' && item.statut !== statutFilter) return false;
      return true;
    }),
    [repas, from, to, typeFilter, statutFilter],
  );

  const summary = useMemo(() => {
    const valides = repas.filter((item) => item.statut === 'valide');
    const month = todayIso().slice(0, 7);
    return {
      total: valides.length,
      totalEnregistre: repas.length,
      mois: valides.filter((item) => item.date_jour.startsWith(month)).length,
      retenue: valides.reduce((sum, item) => sum + num(item.retenue_salaire), 0),
      subvention: valides.reduce((sum, item) => sum + num(item.subvention_appliquee), 0),
    };
  }, [repas]);

  const months = useMemo(() => {
    const map = new Map<string, { mois: string; valides: number; annules: number; retenue: number; subvention: number }>();
    for (const item of filtered) {
      const mois = item.date_jour.slice(0, 7);
      const current = map.get(mois) ?? { mois, valides: 0, annules: 0, retenue: 0, subvention: 0 };
      if (item.statut === 'valide') {
        current.valides += 1;
        current.retenue += num(item.retenue_salaire);
        current.subvention += num(item.subvention_appliquee);
      } else {
        current.annules += 1;
      }
      map.set(mois, current);
    }
    return [...map.values()].sort((a, b) => b.mois.localeCompare(a.mois));
  }, [filtered]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const currentRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const exportCsv = () => {
    if (!employe || repas.length === 0) return;
    const lines = dangoteEmployeeHistoryCsvLines(employe, repas, entrees);
    const slug = `${employe.matricule}-${employe.nom}-${employe.prenom}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9-]+/g, '-')
      .toLowerCase();
    downloadCsv(`dangote-historique-${slug}-tous-mois.csv`, lines);
    toast.success(`Historique exporté : ${repas.length} repas, tous les mois.`);
  };

  const resetFilters = () => {
    setFrom('');
    setTo('');
    setTypeFilter('all');
    setStatutFilter('all');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6 text-xl">
            <History className="h-5 w-5 text-emerald-700" />
            Historique de consommation
          </DialogTitle>
          <DialogDescription>
            {employe
              ? `${employeeName(employe)} · Matricule ${employe.matricule}${employe.service ? ` · ${employe.service}` : ''}`
              : 'Sélectionnez un employé.'}
          </DialogDescription>
        </DialogHeader>

        {employe ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Repas validés"
                value={summary.total}
                hint={`${summary.totalEnregistre} ligne(s) au total, annulations incluses`}
                icon={<Receipt className="h-4 w-4" />}
                tone="green"
              />
              <StatCard
                label="Ce mois"
                value={summary.mois}
                hint={historyMonthLabel(todayIso().slice(0, 7))}
                icon={<CalendarDays className="h-4 w-4" />}
                tone="blue"
              />
              <StatCard
                label="Retenue salariale"
                value={formatMoney(summary.retenue, devise)}
                hint={`Subvention : ${formatMoney(summary.subvention, devise)}`}
                icon={<Wallet className="h-4 w-4" />}
                tone="amber"
              />
              <StatCard
                label="Solde carte"
                value={`${num(employe.repas_restants)} repas`}
                hint="Rechargeable par la RH ou MIAM'S"
                icon={<Wallet className="h-4 w-4" />}
              />
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Du">
                  <input type="date" className={inputClass} value={from} onChange={(event) => setFrom(event.target.value)} />
                </Field>
                <Field label="Au">
                  <input type="date" className={inputClass} value={to} onChange={(event) => setTo(event.target.value)} />
                </Field>
                <Field label="Type">
                  <select className={selectClass} value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as TypeFilter)}>
                    <option value="all">Tous les types</option>
                    <option value="standard">Standard</option>
                    <option value="premium">Premium</option>
                  </select>
                </Field>
                <Field label="Statut">
                  <select className={selectClass} value={statutFilter} onChange={(event) => setStatutFilter(event.target.value as StatutFilter)}>
                    <option value="all">Tous les statuts</option>
                    <option value="valide">Validé</option>
                    <option value="annule">Annulé</option>
                  </select>
                </Field>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={secondaryButtonClass} onClick={resetFilters}>
                  <RefreshCw className="h-4 w-4" /> Réinitialiser
                </button>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={exportCsv}
                  disabled={loading || repas.length === 0}
                  title="Exporte tout l'historique, sans tenir compte des filtres"
                >
                  <Download className="h-4 w-4" /> Exporter tout (CSV)
                </button>
              </div>
            </div>

            {error ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>
            ) : loading ? (
              <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-10 text-sm font-medium text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-700" /> Chargement de l’historique…
              </div>
            ) : repas.length === 0 ? (
              <EmptyState
                title="Aucune consommation enregistrée"
                description="Les repas validés et annulés de cet employé apparaîtront ici, avec l'heure et l'agent qui a scanné."
                icon={<Receipt className="h-6 w-6" />}
              />
            ) : (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                    <p className="text-sm font-black text-slate-800">Synthèse mensuelle</p>
                    <p className="text-xs text-slate-500">Période filtrée · {filtered.length} ligne(s)</p>
                  </div>
                  {months.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-slate-500">Aucun repas sur cette période.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5">Mois</th>
                            <th className="px-4 py-2.5 text-right">Validés</th>
                            <th className="px-4 py-2.5 text-right">Annulés</th>
                            <th className="px-4 py-2.5 text-right">Retenue</th>
                            <th className="px-4 py-2.5 text-right">Subvention</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {months.map((month) => (
                            <tr key={month.mois} className="hover:bg-slate-50/70">
                              <td className="px-4 py-2.5 font-bold text-slate-800">{historyMonthLabel(month.mois)}</td>
                              <td className="px-4 py-2.5 text-right font-black text-emerald-700">{month.valides}</td>
                              <td className="px-4 py-2.5 text-right text-rose-600">{month.annules}</td>
                              <td className="px-4 py-2.5 text-right text-slate-700">{formatMoney(month.retenue, devise)}</td>
                              <td className="px-4 py-2.5 text-right text-slate-500">{formatMoney(month.subvention, devise)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                    <p className="text-sm font-black text-slate-800">Détail des repas</p>
                    <p className="text-xs text-slate-500">
                      Page {safePage} / {pageCount}
                    </p>
                  </div>
                  {currentRows.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-slate-500">Aucun repas ne correspond aux filtres.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5">Date / heure</th>
                            <th className="px-4 py-2.5">Type</th>
                            <th className="px-4 py-2.5 text-right">Montant</th>
                            <th className="px-4 py-2.5">1er scan (entrée)</th>
                            <th className="px-4 py-2.5">Validation</th>
                            <th className="px-4 py-2.5">Statut</th>
                            <th className="px-4 py-2.5">Référence</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {currentRows.map((item) => {
                            const entry = entryByDate.get(item.date_jour);
                            return (
                              <tr key={item.id} className="align-top hover:bg-slate-50/70">
                                <td className="whitespace-nowrap px-4 py-3">
                                  <p className="font-bold text-slate-800">{formatDateFr(item.date_jour)}</p>
                                  <p className="text-slate-500">{formatTimeFr(item.created_at)}</p>
                                </td>
                                <td className="px-4 py-3">
                                  <StatusBadge tone={item.type_repas === 'premium' ? 'amber' : 'slate'}>
                                    {item.type_repas === 'premium' ? 'Premium' : 'Standard'}
                                  </StatusBadge>
                                </td>
                                <td className="whitespace-nowrap px-4 py-3 text-right">
                                  <p className="font-bold text-slate-800">{formatMoney(item.prix, devise)}</p>
                                  <p className="text-slate-500">Retenue {formatMoney(item.retenue_salaire, devise)}</p>
                                </td>
                                <td className="px-4 py-3">
                                  {entry ? (
                                    <>
                                      <p className="font-semibold text-slate-700">{formatDateTimeFr(entry.scanne_le)}</p>
                                      <p className="text-slate-500">{entry.scanne_par_username ?? 'Agent Dangote'}</p>
                                    </>
                                  ) : (
                                    <p className="text-slate-400">—</p>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <p className="font-semibold text-slate-700">{formatDateTimeFr(item.created_at)}</p>
                                  <p className="text-slate-500">{item.superviseur_username ?? 'Agent MIAM’S'}</p>
                                </td>
                                <td className="px-4 py-3">
                                  <StatusBadge tone={item.statut === 'valide' ? 'green' : 'red'}>
                                    {item.statut === 'valide' ? 'Validé' : 'Annulé'}
                                  </StatusBadge>
                                  {item.statut === 'annule' ? (
                                    <p className="mt-1 max-w-[180px] text-[11px] leading-snug text-rose-600">
                                      {formatDateTimeFr(item.annule_le)}
                                      {item.motif_annulation ? ` — ${item.motif_annulation}` : ''}
                                    </p>
                                  ) : null}
                                </td>
                                <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{item.reference ?? '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
                    <p className="text-xs text-slate-500">
                      {filtered.length} repas affichable(s) · l’export CSV contient tout l’historique.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => setPage((value) => Math.max(1, value - 1))}
                        disabled={safePage <= 1}
                      >
                        Précédent
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
                        disabled={safePage >= pageCount}
                      >
                        Suivant
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default DangoteEmployeeHistoryDialog;
