import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2, ScanLine, StopCircle, UtensilsCrossed } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { useAuth } from '@/context/AuthContext';
import { dangoteApi } from '@/lib/dangote';
import type { DangoteApiResponse } from '@/types/dangote';
import DangoteScanHistoryPanel from '@/components/dangote/DangoteScanHistoryPanel';
import {
  DangotePageHeader,
  EmptyState,
  Field,
  inputClass,
  Panel,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/dangote/DangoteUI';

interface ScanResult {
  outcome?: string;
  message?: string;
  employe_id?: string;
  matricule?: string;
  nom?: string;
  prenom?: string;
  service?: string | null;
  repas_restants?: number;
  entree_id?: string;
}

const outcomeLabel = (outcome?: string): string => {
  if (outcome === 'entree') return 'Entrée enregistrée';
  if (outcome === 'deja_entree') return 'Entrée déjà scannée';
  if (outcome === 'deja_repas') return 'Repas déjà validé aujourd’hui';
  if (outcome === 'carte_epuisee') return 'Carte repas épuisée';
  return 'Scan enregistré';
};

const DangoteAgentEntreePage = () => {
  const { user } = useAuth();
  const entiteId = user?.entiteId ?? '';
  const allowed = user?.role === 'agent-dangote';

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerStartedRef = useRef(false);

  const stopScan = async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner && scannerStartedRef.current) {
      scannerStartedRef.current = false;
      await scanner.stop().catch(() => undefined);
    }
    setScanning(false);
  };

  useEffect(() => () => { void stopScan(); }, []);

  const submit = async (value?: string) => {
    const scanned = (value ?? code).trim();
    if (!scanned || busy) return;
    if (!entiteId) {
      setError('Aucune entité Dangote associée à ce compte.');
      return;
    }
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const response = await dangoteApi<DangoteApiResponse>('entry.scan', {
        entiteId,
        code: scanned,
      });
      setResult(response as ScanResult);
      setCode('');
    } catch (err) {
      const failure = err as Error & { outcome?: string; payload?: DangoteApiResponse };
      const payload = failure.payload as unknown as ScanResult | undefined;
      if (payload?.employe_id) {
        setResult(payload);
      } else {
        setError(failure.payload?.message ?? failure.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const startScan = async () => {
    if (scanning || scannerStartedRef.current) return;
    setError('');
    setScanning(true);
    try {
      const scanner = new Html5Qrcode('dangote-agent-entree-scanner');
      scannerRef.current = scanner;
      scannerStartedRef.current = true;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 240 },
        (text) => {
          void stopScan();
          void submit(text);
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
    return <div className="p-8 font-bold text-red-600">Accès réservé à l’agent Dangote.</div>;
  }

  return (
    <div className="space-y-6 p-4 lg:p-8">
      <DangotePageHeader
        eyebrow="1re validation"
        title="Entrée restaurant Dangote"
        description="Scannez le bon de l’employé à son arrivée. Aucun repas n’est débité à cette étape."
        icon={<ScanLine className="h-5 w-5" />}
      />

      <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
        <Panel title="Scanner un bon repas" description="Caméra ou saisie manuelle du QR / matricule.">
          <div className="space-y-3">
            <Field label="QR du bon ou matricule">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  className={inputClass}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') void submit(); }}
                  placeholder="DGT-… ou matricule"
                  autoFocus
                />
                <button className={primaryButtonClass} onClick={() => void submit()} disabled={busy || !code.trim()}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
                  Enregistrer l’entrée
                </button>
                <button className={scanning ? secondaryButtonClass : secondaryButtonClass} onClick={() => void (scanning ? stopScan() : startScan())}>
                  {scanning ? <StopCircle className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                  {scanning ? 'Arrêter' : 'Caméra'}
                </button>
              </div>
            </Field>

            <div id="dangote-agent-entree-scanner" className="mx-auto w-full max-w-sm overflow-hidden rounded-2xl" />

            <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
              Cette étape prouve seulement le passage au restaurant. Le repas sera débité du bon
              et du budget après le scan de l’agent MIAM’S.
            </p>
          </div>
        </Panel>

        <Panel title="Résultat du scan" description="Présentez ensuite le bon au comptoir MIAM’S.">
          {error ? <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p> : null}
          {!error && !result ? (
            <EmptyState
              title="Aucune entrée scannée"
              description="Le scan d’entrée ne débite jamais la carte."
              icon={<UtensilsCrossed className="h-8 w-8" />}
            />
          ) : null}
          {result ? (
            <div className="space-y-3">
              {(() => {
                const entryOk = result.outcome === 'entree' || result.outcome === 'deja_entree';
                return (
                  <div className={`flex items-center gap-3 rounded-2xl p-4 ${entryOk ? 'bg-green-50' : 'bg-amber-50'}`}>
                    <CheckCircle2 className={`h-9 w-9 ${entryOk ? 'text-green-700' : 'text-amber-700'}`} />
                    <div>
                      <p className={`text-xs font-black uppercase tracking-wide ${entryOk ? 'text-green-700' : 'text-amber-700'}`}>
                        {outcomeLabel(result.outcome)}
                      </p>
                      <p className="text-lg font-black text-slate-900">
                        {[result.prenom, result.nom].filter(Boolean).join(' ') || result.matricule}
                      </p>
                      <p className="text-sm text-slate-600">{result.matricule} · {result.service ?? 'Sans service'}</p>
                    </div>
                  </div>
                );
              })()}
              {result.message ? <p className="text-xs font-medium text-slate-500">{result.message}</p> : null}
              <DangoteScanHistoryPanel
                key={`${result.employe_id ?? result.matricule ?? 'scan'}-${result.entree_id ?? result.outcome ?? ''}`}
                entiteId={entiteId}
                employeId={result.employe_id}
                code={result.matricule}
              />
              <button className={secondaryButtonClass} onClick={() => setResult(null)}>
                Scanner le suivant
              </button>
            </div>
          ) : null}
        </Panel>
      </div>
    </div>
  );
};

export default DangoteAgentEntreePage;
