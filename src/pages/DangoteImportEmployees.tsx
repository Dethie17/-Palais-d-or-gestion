import { useState, type ChangeEvent } from 'react';
import { Download, FileUp, Loader2, Users } from 'lucide-react';
import readXlsxFile from 'read-excel-file';
import { useAuth } from '@/context/AuthContext';
import {
  DangoteImportRow,
  DangoteImportSummary,
  downloadCsv,
  importEmployees,
} from '@/lib/dangote';
import { DangotePageHeader, Panel, primaryButtonClass, secondaryButtonClass } from '@/components/dangote/DangoteUI';
import { QrEmployeeCard } from '@/components/dangote/QrEmployeeCard';

interface DangoteImportEmployeesProps {
  entiteId?: string;
  onNavigate?: (page: string) => void;
}

function normHeader(v: string): string {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
}

function splitName(full: string): { nom: string; prenom: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { nom: parts[0] ?? '', prenom: '' };
  return { prenom: parts.slice(0, -1).join(' '), nom: parts[parts.length - 1] };
}

function rowsFromGrid(grid: string[][]): DangoteImportRow[] {
  if (grid.length < 2) return [];
  const header = grid[0].map(normHeader);
  const idx = (...names: string[]) => header.findIndex((h) => names.includes(h));
  const iMat = idx('matricule', 'personnel_no', 'personnel_no_', 'no_personnel', 'id', 'sn_matricule');
  const iNom = idx('nom', 'last_name', 'surname');
  const iPrenom = idx('prenom', 'first_name', 'prenoms');
  const iName = idx('name', 'nom_complet', 'full_name', 'employe', 'employee');
  const iTel = idx('telephone', 'phone', 'tel', 'mobile');
  const iPhoto = idx('photo_url', 'image_url', 'photo');
  if (iMat < 0 || (iNom < 0 && iName < 0)) return [];

  const out: DangoteImportRow[] = [];
  const seen = new Set<string>();
  for (const raw of grid.slice(1)) {
    const cell = (i: number) => (i >= 0 ? String(raw[i] ?? '').trim() : '');
    const matricule = cell(iMat);
    if (!matricule || /^sn$/i.test(matricule)) continue;
    if (seen.has(matricule)) continue;
    seen.add(matricule);
    let nom = cell(iNom);
    let prenom = cell(iPrenom);
    if (!nom && iName >= 0) {
      const sp = splitName(cell(iName));
      nom = sp.nom; prenom = sp.prenom;
    }
    if (!nom && !prenom) continue;
    if (!prenom) prenom = nom; // ensure required field
    out.push({
      matricule,
      nom,
      prenom,
      telephone: cell(iTel) || undefined,
      photo_url: cell(iPhoto) || undefined,
    });
  }
  return out;
}

function parseCsv(text: string): DangoteImportRow[] {
  const normalized = text.replace(/^\uFEFF/, '').trim();
  if (!normalized) return [];
  const lines = normalized.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];
  const delimiter = lines[0].includes(';') ? ';' : ',';
  const grid = lines.map((line) => line.split(delimiter).map((value) => value.trim().replace(/^"|"$/g, '')));
  return rowsFromGrid(grid);
}

export const DangoteImportEmployees = ({ entiteId, onNavigate }: DangoteImportEmployeesProps) => {
  const { user } = useAuth();
  const resolvedEntiteId = entiteId ?? user?.entiteId ?? '';

  const [rows, setRows] = useState<DangoteImportRow[]>([]);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<DangoteImportSummary | null>(null);

  const applyRows = (parsed: DangoteImportRow[]) => {
    setRows(parsed);
    setSummary(null);
    setError(parsed.length === 0 ? 'Aucune ligne valide détectée. Vérifiez les colonnes (matricule, nom/prénom ou name).' : null);
  };

  const applyCsv = (text: string) => {
    setCsvText(text);
    applyRows(parseCsv(text));
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError(null);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.ods') || lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const raw = await readXlsxFile(file);
        const grid = raw.map((row) => row.map((cell) => (cell == null ? '' : String(cell).trim())));
        setCsvText('');
        applyRows(rowsFromGrid(grid));
      } else {
        applyCsv(await file.text());
      }
    } catch {
      setError('Impossible de lire ce fichier. Formats acceptés : .ods, .xlsx, .csv.');
    }
  };

  const handleImport = async () => {
    if (!resolvedEntiteId) {
      setError('Aucune entité Dangote associée à ce compte.');
      return;
    }
    if (rows.length === 0) {
      setError('Aucun employé à importer.');
      return;
    }

    setLoading(true);
    setError(null);
    setSummary(null);
    try {
      const result = await importEmployees(resolvedEntiteId, rows);
      setSummary(result);
      if (result.imported > 0) {
        setRows([]);
        setCsvText('');
        setFileName(null);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleTemplate = () => {
    downloadCsv('modele-employes-dangote.csv', [
      ['matricule', 'nom', 'prenom', 'telephone', 'photo_url'],
      ['EMP-001', 'DIOP', 'Awa', '771234567', ''],
    ]);
  };

  return (
    <div className="space-y-6 p-4 lg:p-8">
      <DangotePageHeader
        eyebrow="Direction du Capital Humain"
        title="Import des employés"
        description="Chargez un fichier (.ods, .xlsx ou .csv), vérifiez les cartes puis importez. Chaque employé reçoit un QR code unique (sans doublon)."
        icon={<Users className="h-5 w-5" />}
        actions={
          <>
            {onNavigate ? (
              <button className={secondaryButtonClass} onClick={() => onNavigate('dangote-rh')}>
                ← Retour
              </button>
            ) : null}
            <button className={secondaryButtonClass} onClick={handleTemplate}>
              <Download className="h-4 w-4" /> Modèle CSV
            </button>
            <button
              className={primaryButtonClass}
              onClick={() => void handleImport()}
              disabled={loading || rows.length === 0}
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
              Importer {rows.length > 0 ? `(${rows.length})` : ''}
            </button>
          </>
        }
      />

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      ) : null}

      {summary ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <p className="font-bold">
            {summary.imported} importé(s), {summary.skipped} ignoré(s), {summary.failed} échec(s).
          </p>
          {summary.errors.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {summary.errors.slice(0, 6).map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel title="Fichier employés" description="Formats : .ods / .xlsx / .csv. Colonnes reconnues : matricule (ou Personnel No.), nom & prénom (ou Name), téléphone, photo_url (optionnelle).">
          <div className="space-y-4">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/70 px-4 py-8 text-sm font-semibold text-slate-600 transition hover:border-emerald-400 hover:bg-emerald-50/60">
              <FileUp className="h-5 w-5 text-emerald-700" />
              {fileName ?? 'Choisir un fichier (.ods, .xlsx, .csv)'}
              <input type="file" accept=".csv,text/csv,.ods,.xlsx,.xls,application/vnd.oasis.opendocument.spreadsheet,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(event) => void handleFileChange(event)} />
            </label>

            <div>
              <label htmlFor="csv-paste" className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">
                ou coller les lignes CSV
              </label>
              <textarea
                id="csv-paste"
                rows={6}
                value={csvText}
                onChange={(event) => applyCsv(event.target.value)}
                placeholder={'matricule,nom,prenom,telephone\nEMP-001,DIOP,Awa,771234567'}
                className="block w-full resize-y rounded-xl border border-slate-200 bg-white/80 px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600"
              />
            </div>

            <div className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
              {rows.length === 0
                ? 'Aucune ligne détectée.'
                : `${rows.length} employé(s) détecté(s) (doublons matricule retirés). Les matricules déjà présents en base seront ignorés, QR unique conservé.`}
            </div>
          </div>
        </Panel>

        <Panel title="Aperçu des cartes" description="Les 8 premières cartes du fichier.">
          {rows.length === 0 ? (
            <p className="text-sm text-slate-500">L’aperçu apparaîtra après le chargement du fichier.</p>
          ) : (
            <div className="space-y-4">
              {rows.slice(0, 8).map((row, index) => (
                <QrEmployeeCard
                  key={`${row.matricule}-${index}`}
                  employe={row}
                  compact
                />
              ))}
              {rows.length > 8 ? (
                <p className="text-center text-xs font-semibold text-slate-400">
                  + {rows.length - 8} autre(s) carte(s)
                </p>
              ) : null}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};

export default DangoteImportEmployees;
