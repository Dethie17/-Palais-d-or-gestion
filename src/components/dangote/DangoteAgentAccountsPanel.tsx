import { useState } from 'react';
import { BadgeCheck, KeyRound, Loader2, ScanLine, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { postAdminAction } from '@/lib/adminApi';
import { Field, inputClass, Panel, primaryButtonClass } from '@/components/dangote/DangoteUI';

const DangoteAgentAccountsPanel = () => {
  const { user } = useAuth();
  const entiteId = user?.entiteId ?? '';
  const [role, setRole] = useState<'agent-dangote' | 'agent-miams'>('agent-dangote');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = username.trim().toLowerCase();
    if (!name || password.length < 8) {
      toast.error('Identifiant requis et mot de passe de 8 caractères minimum.');
      return;
    }
    if (!entiteId) {
      toast.error('Aucune entité Dangote associée à ce compte.');
      return;
    }
    setBusy(true);
    try {
      const result = await postAdminAction('/api/auth/create-user', {
        username: name,
        password,
        role,
        entiteId,
      });
      if (!result.ok) {
        toast.error(result.error ?? 'Création impossible.');
        return;
      }
      toast.success(`Compte ${role === 'agent-dangote' ? 'Agent Dangote' : "Agent MIAM'S"} créé.`);
      setUsername('');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Comptes agents"
      description="Créez les comptes de scan utilisés au restaurant. Les agents ne peuvent ni recharger le budget ni gérer les employés."
    >
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setRole('agent-dangote')}
            className={`rounded-xl border px-3 py-3 text-left transition ${
              role === 'agent-dangote' ? 'border-amber-600 bg-amber-50' : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <p className="flex items-center gap-1.5 text-sm font-black text-slate-900"><ScanLine className="h-4 w-4" /> Agent Dangote</p>
            <p className="mt-1 text-xs text-slate-500">1er scan : entrée au restaurant, sans débit.</p>
          </button>
          <button
            type="button"
            onClick={() => setRole('agent-miams')}
            className={`rounded-xl border px-3 py-3 text-left transition ${
              role === 'agent-miams' ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <p className="flex items-center gap-1.5 text-sm font-black text-slate-900"><BadgeCheck className="h-4 w-4" /> Agent MIAM’S</p>
            <p className="mt-1 text-xs text-slate-500">2e scan : validation, débit carte + budget.</p>
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Identifiant de l’agent">
            <input
              className={inputClass}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="off"
              placeholder="ex : agent.entree"
            />
          </Field>
          <Field label="Mot de passe initial" hint="8 caractères minimum, à changer à la première connexion.">
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${inputClass} pl-9`}
                type="text"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                placeholder="Mot de passe"
              />
            </div>
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button className={primaryButtonClass} type="submit" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            Créer le compte agent
          </button>
          <p className="text-xs text-slate-500">
            Communiquez l’identifiant et le mot de passe à l’agent, puis demandez-lui de le changer.
          </p>
        </div>
      </form>
    </Panel>
  );
};

export default DangoteAgentAccountsPanel;
