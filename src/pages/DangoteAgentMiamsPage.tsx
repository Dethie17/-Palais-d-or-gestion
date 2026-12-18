import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  CheckCircle2,
  CreditCard,
  Loader2,
  RefreshCw,
  ScanLine,
  StopCircle,
  Users,
  Wallet,
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { dangoteApi, formatMoney } from '@/lib/dangote';
import type { DangoteApiResponse } from '@/types/dangote';
import DangoteCardRechargeDialog from '@/components/dangote/DangoteCardRechargeDialog';
import DangoteScanHistoryPanel from '@/components/dangote/DangoteScanHistoryPanel';
import {
  DangotePageHeader,
  EmptyState,
  Field,
  inputClass,
  Panel,
  primaryButtonClass,
  secondaryButtonClass,
  StatCard,
} from '@/components/dangote/DangoteUI';

interface PreparedMeal {
  employe_id: string;
  matricule: string;
  nom: string;
  prenom: string;
  service: string | null;
  poste: string | null;
  repas_restants: number;
  entree_id: string;
  scanne_par: string | null;
  prix_standard: number;
  prix_premium: number;
  menu_standard_id: string | null;
  menu_premium_id: string | null;
  subvention_jour: number;
  devise: string;
  budget_solde: number;
}

interface ValidatedMeal {
  repas_id?: string;
  reference?: string;
  matricule?: string;
  nom?: string;
  prenom?: string;
  prix?: number;
  subvention?: number;
  retenue?: number;
  repas_restants?: number;
  solde_apres?: number;
}

interface PendingEntry {
  id: string;
  employe_id: string;
  scanne_par_username: string | null;
  scanne_le: string;
  employe: {
    id: string;
    matricule: string;
    nom: string;
    prenom: string;
    service: string | null;
    repas_restants: number;
  } | null;
}

const DangoteAgentMiamsPage = () => {
  const { user } = useAuth();
  const entiteId = user?.entiteId ?? '';
  const allowed = user?.role === 'agent-miams';

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState('');
  const [prepared, setPrepared] = useState<PreparedMeal | null>(null);
  const [validated, setValidated] = useState<ValidatedMeal | null>(null);
  const [typeRepas, setTypeRepas] = useState<'standard' | 'premium'>('standard');
  const [scanning, setScanning] = useState(false);
  const [pending, setPending] = useState<PendingEntry[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [rechargeOpen, setRechargeOpen] = useState(false);
  const [rechargeAllOpen, setRechargeAllOpen] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerStartedRef = useRef(false);

  const stopScan = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner && scannerStartedRef.current) {
      scannerStartedRef.current = false;
      await scanner.stop().catch(() => undefined);
    }
    setScanning(false);
  }, []);

  useEffect(() => () => { void stopScan(); }, [stopScan]);

  const loadPending = useCallback(async () => {
    if (!entiteId) return;
    setPendingLoading(true);
    try {
      const result = await dangoteApi<{ entries?: PendingEntry[] }>('entry.pending', { entiteId });
      setPending(result.entries ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPendingLoading(false);
    }
  }, [entiteId]);

  useEffect(() => {
    if (allowed) void loadPending();
  }, [allowed, loadPending]);

  const prepare = async (value?: string) => {
    const scanned = (value ?? code).trim();
    if (!scanned || busy) return;
    if (!entiteId) {
      setError('Aucune entité Dangote associée à ce compte.');
      return;
    }
    setBusy(true);
    setError('');
    setPrepared(null);
    setValidated(null);
    try {
      const result = await dangoteApi<PreparedMeal>('meal.prepare', { entiteId, code: scanned });
      setPrepared(result);
      setTypeRepas('standard');
      setCode('');
    } catch (err) {
      const failure = err as Error & { payload?: DangoteApiResponse };
      setError(failure.payload?.message ?? failure.message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!prepared || validating) return;
    setValidating(true);
    setError('');
    try {
      const result = await dangoteApi<DangoteApiResponse>('meal.validate', {
        entiteId,
        employeId: prepared.employe_id,
        typeRepas,
        menuId: typeRepas === 'premium' ? prepared.menu_premium_id : prepared.menu_standard_id,
        source: 'agent-miams',
      });
      setValidated(result as ValidatedMeal);
      setPrepared(null);
      toast.success('Repas validé, carte et budget débités.');
      void loadPending();
    } catch (err) {
      const failure = err as Error & { payload?: DangoteApiResponse };
      setError(failure.payload?.message ?? failure.message);
    } finally {
      setValidating(false);
    }
  };

  const startScan = async () => {
    if (scanning || scannerStartedRef.current) return;
    setError('');
    setScanning(true);
    try {
      const scanner = new Html5Qrcode('dangote-agent-miams-scanner');
      scannerRef.current = scanner;
      scannerStartedRef.current = true;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 240 },
        (text) => {
          void stopScan();
          void prepare(text);
        },
        () => undefined,
      );
    } catch {
      scannerStartedRef.current = false;
      scannerRef.current = null;
      setScanning(false);
      setError('Caméra indisponible. Saisissez le QR ou le matricule manuellement.');
    }
  };

  if (!allowed) {
    return <div className="p-8 font-bold text-red-600">Accès réservé à l’agent MIAM’S.</div>;
  }

  const price = prepared ? (typeRepas === 'premium' ? prepared.prix_premium : prepared.prix_standard) : 0;
  const retenue = prepared ? Math.max(0, price - Math.min(prepared.subvention_jour, price)) : 0;

  return (
    <div className="space-y-6 p-4 lg:p-8">
      <DangotePageHeader
        eyebrow="2e validation"
        title="Validation et débit du repas"
        description="Scannez le bon après le passage chez l’agent Dangote. Cette validation débite 1 repas de la carte et le budget."
        icon={<BadgeCheck className="h-5 w-5" />}
        actions={
          <>
            <button className={secondaryButtonClass} onClick={() => void loadPending()} disabled={pendingLoading}>
              {pendingLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Actualiser
            </button>
            <button className={secondaryButtonClass} onClick={() => setRechargeAllOpen(true)}>
              <CreditCard className="h-4 w-4" /> Recharger toutes les cartes
            </button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Entrées en attente" value={pending.length} hint="Scannées par l’agent Dangote" tone="amber" icon={<Users className="h-5 w-5" />} />
        <StatCard label="Repas validés aujourd’hui" value={validated ? 1 : 0} hint="Dernière validation de cette session" tone="green" icon={<CheckCircle2 className="h-5 w-5" />} />
        <StatCard label="Budget disponible" value={prepared ? formatMoney(prepared.budget_solde, prepared.devise) : '—'} tone="blue" icon={<Wallet className="h-5 w-5" />} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
        <Panel title="Scanner le bon repas" description="Le scan prépare la validation ; le débit est confirmé par un clic.">
          <div className="space-y-3">
            <Field label="QR du bon ou matricule">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  className={inputClass}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') void prepare(); }}
                  placeholder="DGT-… ou matricule"
                  autoFocus
                />
                <button className={primaryButtonClass} onClick={() => void prepare()} disabled={busy || !code.trim()}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
                  Vérifier le bon
                </button>
                <button className={secondaryButtonClass} onClick={() => void (scanning ? stopScan() : startScan())}>
                  {scanning ? <StopCircle className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                  {scanning ? 'Arrêter' : 'Caméra'}
                </button>
              </div>
            </Field>

            <div id="dangote-agent-miams-scanner" className="mx-auto w-full max-w-sm overflow-hidden rounded-2xl" />

            <p className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              Un seul repas par jour. Le débit est refusé si l’agent Dangote n’a pas scanné
              l’entrée, si la carte est épuisée ou si le budget est insuffisant.
            </p>
          </div>
        </Panel>

        <Panel title="Confirmer le repas" description="Vérifiez l’employé et le montant avant de débiter.">
          {error ? <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p> : null}

          {!error && !prepared && !validated ? (
            <EmptyState
              title="Aucun bon en cours"
              description="Scannez un bon dont l’entrée a déjà été enregistrée."
              icon={<BadgeCheck className="h-8 w-8" />}
            />
          ) : null}

          {prepared ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-slate-50 p-3">
                <p className="text-lg font-black text-slate-900">
                  {[prepared.prenom, prepared.nom].filter(Boolean).join(' ')}
                </p>
                <p className="text-xs text-slate-500">
                  {prepared.matricule} · {prepared.service ?? 'Sans service'} · Entrée scannée par {prepared.scanne_par ?? "l'agent Dangote"}
                </p>
              </div>

              <DangoteScanHistoryPanel
                key={prepared.entree_id}
                entiteId={entiteId}
                employeId={prepared.employe_id}
                code={prepared.matricule}
              />

              <div className="grid grid-cols-2 gap-2">
                {(['standard', 'premium'] as const).map((type) => {
                  const typePrice = type === 'premium' ? prepared.prix_premium : prepared.prix_standard;
                  return (
                    <button
                      key={type}
                      onClick={() => setTypeRepas(type)}
                      className={`rounded-xl border px-3 py-3 text-left transition ${
                        typeRepas === type ? 'border-green-700 bg-green-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-black uppercase tracking-wide text-slate-500">{type}</p>
                      <p className="mt-1 text-lg font-black text-slate-900">{formatMoney(typePrice, prepared.devise)}</p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 rounded-xl border border-slate-200 p-3 text-sm text-slate-700">
                <p className="flex justify-between"><span>Prix du repas</span><strong>{formatMoney(price, prepared.devise)}</strong></p>
                <p className="flex justify-between"><span>Subvention</span><strong>{formatMoney(Math.min(prepared.subvention_jour, price), prepared.devise)}</strong></p>
                <p className="flex justify-between"><span>Retenue budget</span><strong>{formatMoney(retenue, prepared.devise)}</strong></p>
                <p className="flex justify-between border-t border-slate-100 pt-1"><span>Repas restants</span><strong>{prepared.repas_restants}</strong></p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button className={primaryButtonClass} onClick={() => void confirm()} disabled={validating}>
                  {validating ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Valider et débiter
                </button>
                <button className={secondaryButtonClass} onClick={() => setPrepared(null)} disabled={validating}>
                  Annuler
                </button>
                <button className={secondaryButtonClass} onClick={() => setRechargeOpen(true)}>
                  <CreditCard className="h-4 w-4" /> Recharger sa carte
                </button>
              </div>
            </div>
          ) : null}

          {validated ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-2xl bg-green-50 p-4">
                <CheckCircle2 className="h-9 w-9 text-green-700" />
                <div>
                  <p className="text-xs font-black uppercase tracking-wide text-green-700">Repas validé</p>
                  <p className="text-lg font-black text-slate-900">
                    {[validated.prenom, validated.nom].filter(Boolean).join(' ') || validated.matricule}
                  </p>
                  <p className="text-xs text-slate-500">{validated.reference}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <p className="rounded-xl border border-slate-200 p-2">Débit budget<br /><strong>{formatMoney(validated.retenue ?? 0, prepared?.devise ?? 'FCFA')}</strong></p>
                <p className="rounded-xl border border-slate-200 p-2">Repas restants<br /><strong>{validated.repas_restants ?? '—'}</strong></p>
              </div>
              <button className={secondaryButtonClass} onClick={() => setValidated(null)}>
                Valider un autre repas
              </button>
            </div>
          ) : null}
        </Panel>
      </div>

      <Panel title={`Entrées en attente (${pending.length})`} description="Cliquez sur une entrée pour préparer sa validation.">
        {pendingLoading ? (
          <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement…</p>
        ) : pending.length === 0 ? (
          <EmptyState title="Aucune entrée en attente" description="Les scans de l’agent Dangote apparaîtront ici." icon={<Users className="h-8 w-8" />} />
        ) : (
          <div className="space-y-1">
            {pending.map((entry) => (
              <button
                key={entry.id}
                className="flex w-full items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-left hover:bg-slate-50"
                onClick={() => void prepare(entry.employe?.matricule ?? '')}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-xs font-black text-amber-800">
                  {entry.employe?.prenom?.[0]}{entry.employe?.nom?.[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-slate-800">
                    {[entry.employe?.prenom, entry.employe?.nom].filter(Boolean).join(' ')}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {entry.employe?.matricule} · {entry.employe?.service ?? '—'} · {entry.employe?.repas_restants ?? 0} repas
                  </span>
                </span>
                <BadgeCheck className="h-4 w-4 text-green-700" />
              </button>
            ))}
          </div>
        )}
      </Panel>

      {prepared ? (
        <DangoteCardRechargeDialog
          open={rechargeOpen}
          onOpenChange={setRechargeOpen}
          entiteId={entiteId}
          employe={{
            id: prepared.employe_id,
            matricule: prepared.matricule,
            nom: prepared.nom,
            prenom: prepared.prenom,
            repas_restants: prepared.repas_restants,
          }}
          onDone={() => { void prepare(prepared.matricule); void loadPending(); }}
        />
      ) : null}

      <DangoteCardRechargeDialog
        open={rechargeAllOpen}
        onOpenChange={setRechargeAllOpen}
        entiteId={entiteId}
        onDone={loadPending}
      />
    </div>
  );
};

export default DangoteAgentMiamsPage;
