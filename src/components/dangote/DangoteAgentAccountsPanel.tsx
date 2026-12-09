import { useState } from 'react';
import { BadgeCheck, KeyRound, Loader2, ScanLine, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { postAdminAction } from '@/lib/adminApi';
import { Field, inputClass, Panel, primaryButtonClass } from '@/components/dangote/DangoteUI';

type AgentRole = 'agent-dangote' | 'agent-miams';

interface Props {
  role: AgentRole;
}

const DangoteAgentAccountsPanel = ({ role }: Props) => {
  const { user } = useAuth();
  const entiteId = user?.entiteId ?? '';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const isDangote = role === 'agent-dangote';
  const roleLabel = isDangote ? 'Agent Dangote' : "Agent MIAM'S";
  const RoleIcon = isDangote ? ScanLine : BadgeCheck;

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
      toast.success(`Compte ${roleLabel} créé.`);
      setUsername('');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title={`Comptes ${roleLabel}`}
      description={
        isDangote
          ? "Cet espace crée uniquement les agents du 1er scan (entrée au restaurant, sans débit)."
          : "Cet espace crée uniquement les agents du 2e scan (validation du repas, débit carte + budget)."
      }
    >
      <form onSubmit={submit} className="space-y-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
          <p className="flex items-center gap-1.5 text-sm font-black text-slate-900">
            <RoleIcon className="h-4 w-4" /> {roleLabel}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isDangote
              ? "L'agent Dangote scanne le bon à l'entrée. Aucun repas n'est débité à ce stade."
              : "L'agent MIAM'S scanne le même bon pour valider et débiter un repas."}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Identifiant de l’agent">
            <input
              className={inputClass}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="off"
              placeholder={isDangote ? 'ex : agent.entree' : 'ex : agent.miams'}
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
            Créer le compte {roleLabel}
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
