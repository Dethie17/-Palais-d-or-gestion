import { useEffect, useMemo, useState } from 'react';
import { Download, KeyRound, Loader2, Printer, RefreshCw, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { dangoteApi, employeeName, fetchDangoteDashboard } from '@/lib/dangote';
import type { DangoteDashboard, DangoteEmploye } from '@/types/dangote';
import { DangotePageHeader, EmptyState, Panel, primaryButtonClass, secondaryButtonClass } from '@/components/dangote/DangoteUI';

type PinRow = { id: string; matricule: string; nom: string; prenom: string; poste: string | null; service: string | null; pin: string; generatedAt: string };

function downloadCsv(rows: PinRow[]) {
  const header = ['nom', 'prenom', 'matricule', 'poste', 'service', 'pin', 'date_generation'];
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const body = rows.map((r) => [r.nom, r.prenom, r.matricule, r.poste ?? '', r.service ?? '', r.pin, r.generatedAt].map(escape).join(';'));
  const csv = '\uFEFF' + [header.join(';'), ...body].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `codes-pin-dangote-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function DangoteCodesPinPage() {
  const { user } = useAuth();
  const entiteId = user?.entiteId ?? null;
  const [dashboard, setDashboard] = useState<DangoteDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pins, setPins] = useState<PinRow[]>([]);

  const load = async () => {
    if (!entiteId) { setLoading(false); return; }
    setLoading(true);
    try { setDashboard(await fetchDangoteDashboard(entiteId)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Chargement impossible.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [entiteId]);

  const employes = useMemo(() => (dashboard?.employes ?? []).slice().sort((a, b) => employeeName(a).localeCompare(employeeName(b), 'fr')), [dashboard?.employes]);

  const generateAll = async () => {
    if (!entiteId) return;
    if (!window.confirm(`Générer/réinitialiser les codes PIN pour ${employes.length} employé(s) ? Les anciens PIN seront invalidés.`)) return;
    setBusy(true);
    try {
      const result = await dangoteApi<{ count: number; pins: Array<{ id: string; matricule: string; nom: string; prenom: string; poste: string | null; service: string | null; pin: string }> }>('employee.reset-pin-bulk', { entiteId });
      const now = new Date().toLocaleString('fr-FR');
      const rows: PinRow[] = (result.pins ?? []).map((p) => ({ id: p.id, matricule: p.matricule, nom: p.nom, prenom: p.prenom, poste: p.poste ?? null, service: p.service ?? null, pin: p.pin, generatedAt: now }));
      setPins(rows);
      toast.success(`${result.count ?? rows.length} code(s) PIN généré(s). Téléchargez le CSV maintenant.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Génération impossible.'); }
    finally { setBusy(false); }
  };

  const generateOne = async (employe: DangoteEmploye) => {
    if (!entiteId) return;
    if (!window.confirm(`Réinitialiser le code PIN de ${employeeName(employe)} (${employe.matricule}) ? L'ancien PIN sera invalidé.`)) return;
    setBusy(true);
    try {
      const result = await dangoteApi<{ pin: string }>('employee.reset-pin', { entiteId, id: employe.id });
      const now = new Date().toLocaleString('fr-FR');
      const row: PinRow = { id: employe.id, matricule: employe.matricule, nom: employe.nom, prenom: employe.prenom, poste: employe.poste ?? null, service: employe.service ?? null, pin: result.pin, generatedAt: now };
      setPins((prev) => {
        const next = prev.filter((p) => p.id !== row.id);
        return [row, ...next];
      });
      toast.success(`Code PIN généré pour ${employeeName(employe)}.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Réinitialisation impossible.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-6 p-4 lg:p-8">
      <DangotePageHeader
        eyebrow="Sécurité employé"
        title="Codes PIN employés"
        description="Générez les codes PIN de connexion des employés Dangote, puis téléchargez ou imprimez la liste pour remise confidentielle."
        icon={<KeyRound className="h-6 w-6" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <button className={secondaryButtonClass} onClick={() => void load()} disabled={loading || busy}><RefreshCw className="h-4 w-4" /> Actualiser</button>
            <button className={secondaryButtonClass} onClick={() => downloadCsv(pins)} disabled={pins.length === 0}><Download className="h-4 w-4" /> Télécharger CSV</button>
            <button className={secondaryButtonClass} onClick={() => window.print()} disabled={pins.length === 0}><Printer className="h-4 w-4" /> Imprimer</button>
            <button className={primaryButtonClass} onClick={() => void generateAll()} disabled={busy || employes.length === 0}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Générer / Réinitialiser tous les PIN
            </button>
          </div>
        }
      />

      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <p className="font-bold">Important</p>
            <p>Les codes PIN sont affichés <strong>une seule fois</strong> après génération. Téléchargez le CSV ou imprimez la liste immédiatement, puis remettez chaque code à son employé de façon confidentielle. Un nouveau PIN invalide l'ancien.</p>
          </div>
        </div>
      </div>

      <Panel title="PIN générés (session en cours)" description="Cette liste contient uniquement les PIN générés maintenant. Après rechargement, les PIN ne sont plus visibles.">
        {pins.length === 0 ? <EmptyState title="Aucun PIN généré pour l'instant" description="Cliquez sur « Générer / Réinitialiser tous les PIN » pour créer les codes des employés." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Nom</th>
                  <th className="px-3 py-2">Prénom</th>
                  <th className="px-3 py-2">Matricule</th>
                  <th className="px-3 py-2">Poste / Service</th>
                  <th className="px-3 py-2">Code PIN</th>
                  <th className="px-3 py-2">Généré le</th>
                </tr>
              </thead>
              <tbody>
                {pins.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium text-slate-900">{row.nom}</td>
                    <td className="px-3 py-2 text-slate-700">{row.prenom}</td>
                    <td className="px-3 py-2 font-mono text-slate-700">{row.matricule}</td>
                    <td className="px-3 py-2 text-slate-600">{row.poste || row.service || '—'}</td>
                    <td className="px-3 py-2"><span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-white">{row.pin}</span></td>
                    <td className="px-3 py-2 text-xs text-slate-500">{row.generatedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title={`Employés (${employes.length})`} description="Réinitialisez le PIN d’un employé individuellement si nécessaire.">
        {loading ? <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Chargement…</div>
          : employes.length === 0 ? <EmptyState title="Aucun employé" description="Importez ou créez des employés d’abord." />
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Nom</th>
                    <th className="px-3 py-2">Prénom</th>
                    <th className="px-3 py-2">Matricule</th>
                    <th className="px-3 py-2">Poste / Service</th>
                    <th className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {employes.map((employe) => (
                    <tr key={employe.id} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium text-slate-900">{employe.nom}</td>
                      <td className="px-3 py-2 text-slate-700">{employe.prenom}</td>
                      <td className="px-3 py-2 font-mono text-slate-700">{employe.matricule}</td>
                      <td className="px-3 py-2 text-slate-600">{employe.poste || employe.service || '—'}</td>
                      <td className="px-3 py-2">
                        <button className={secondaryButtonClass} disabled={busy} onClick={() => void generateOne(employe)}>
                          <KeyRound className="h-4 w-4" /> Réinitialiser PIN
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Panel>
    </div>
  );
}
