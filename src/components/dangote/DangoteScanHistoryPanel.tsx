import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Loader2, RefreshCw, UtensilsCrossed } from 'lucide-react';
import {
  employeeName,
  fetchDangoteScanHistory,
  formatDateFr,
  formatTimeFr,
  type DangoteScanHistoryResult,
} from '@/lib/dangote';
import {
  EmptyState,
  StatusBadge,
  secondaryButtonClass,
} from '@/components/dangote/DangoteUI';

interface Props {
  entiteId: string;
  employeId?: string;
  code?: string;
}

const DangoteScanHistoryPanel = ({ entiteId, employeId, code }: Props) => {
  const [data, setData] = useState<DangoteScanHistoryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!entiteId || (!employeId && !code)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await fetchDangoteScanHistory(entiteId, { employeId, code });
      setData(result);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Impossible de charger l’historique.');
    } finally {
      setLoading(false);
    }
  }, [entiteId, employeId, code]);

  useEffect(() => {
    void load();
  }, [load]);

  const entryByDate = useMemo(
    () => new Map((data?.entrees ?? []).map((entree) => [entree.date_jour, entree])),
    [data],
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-sm font-black text-slate-900">
            <History className="h-4 w-4 text-emerald-700" />
            Historique de consommation
          </p>
          <p className="text-xs text-slate-500">Date, heure et plats restants de l’employé.</p>
        </div>
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => void load()}
          disabled={loading}
          title="Actualiser"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </button>
      </div>

      {error ? (
        <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-700">{error}</p>
      ) : null}

      {loading && !data ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
          Chargement de l’historique…
        </p>
      ) : null}

      {data ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-black text-slate-900">{employeeName(data.employe)}</p>
              <p className="text-xs text-slate-500">
                {data.employe.matricule} · {data.employe.service ?? 'Sans service'}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50 px-3 py-2 text-right">
              <p className="text-[10px] font-black uppercase tracking-wide text-emerald-700">Plats restants</p>
              <p className="text-2xl font-black leading-none text-emerald-800">{data.employe.repas_restants ?? 0}</p>
            </div>
          </div>

          {data.repas.length === 0 ? (
            data.entrees.length === 0 ? (
              <EmptyState
                title="Aucune consommation enregistrée"
                description="Les repas validés de cet employé apparaîtront ici avec la date et l’heure."
                icon={<UtensilsCrossed className="h-6 w-6" />}
              />
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">Entrées récentes</p>
                {data.entrees.slice(0, 10).map((entree) => (
                  <div key={entree.id} className="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-800">
                        {formatDateFr(entree.date_jour)} · {formatTimeFr(entree.scanne_le)}
                      </p>
                      <p className="text-[11px] text-slate-500">{entree.scanne_par_username ?? 'Agent Dangote'}</p>
                    </div>
                    <StatusBadge tone={entree.statut === 'consomme' ? 'green' : 'amber'}>
                      {entree.statut === 'consomme' ? 'Consommé' : 'En attente'}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {data.repas.map((repas) => {
                const entry = entryByDate.get(repas.date_jour);
                return (
                  <div key={repas.id} className="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-800">
                        {formatDateFr(repas.date_jour)} · {formatTimeFr(repas.created_at)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {entry ? `Entrée scannée à ${formatTimeFr(entry.scanne_le)}` : 'Sans scan d’entrée'}
                        {repas.reference ? ` · ${repas.reference}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge tone={repas.type_repas === 'premium' ? 'amber' : 'slate'}>
                        {repas.type_repas === 'premium' ? 'Premium' : 'Standard'}
                      </StatusBadge>
                      <StatusBadge tone={repas.statut === 'valide' ? 'green' : 'red'}>
                        {repas.statut === 'valide' ? 'Validé' : 'Annulé'}
                      </StatusBadge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};

export default DangoteScanHistoryPanel;
