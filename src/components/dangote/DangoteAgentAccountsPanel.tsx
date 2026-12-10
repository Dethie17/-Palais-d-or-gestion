import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, KeyRound, Loader2, Pencil, RefreshCw, ScanLine, ShieldCheck, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { postAdminAction, postAdminJson } from '@/lib/adminApi';
import { formatDateFr } from '@/lib/dangote';
import {
  Field,
  inputClass,
  Panel,
  primaryButtonClass,
  secondaryButtonClass,
  StatusBadge,
} from '@/components/dangote/DangoteUI';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type AgentRole = 'agent-dangote' | 'agent-miams';

interface AgentAccount {
  username: string;
  role: AgentRole;
  entiteId: string | null;
  createdAt: string | null;
}

interface AgentAccountsPayload {
  ok: boolean;
  accounts?: AgentAccount[];
  error?: string;
}

interface AgentAccountUpdatePayload {
  ok: boolean;
  username?: string;
  passwordChanged?: boolean;
  error?: string;
}

interface Props {
  role: AgentRole;
}

const DangoteAgentAccountsPanel = ({ role }: Props) => {
  const { user } = useAuth();
  const entiteId = user?.entiteId ?? '';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const [accounts, setAccounts] = useState<AgentAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AgentAccount | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const isDangote = role === 'agent-dangote';
  const roleLabel = isDangote ? 'Agent Dangote' : "Agent MIAM'S";
  const RoleIcon = isDangote ? ScanLine : BadgeCheck;

  const loadAccounts = useCallback(async () => {
    if (!entiteId) {
      setAccounts([]);
      setLoadingAccounts(false);
      setListError('Aucune entité Dangote associée à ce compte.');
      return;
    }
    setLoadingAccounts(true);
    setListError(null);
    const result = await postAdminJson<AgentAccountsPayload>(
      '/api/auth/create-user?action=list-agent-accounts',
      { entiteId },
    );
    if (!result.ok) {
      setAccounts([]);
      setListError(result.error ?? 'Impossible de charger les comptes agents.');
    } else {
      setAccounts(result.data?.accounts ?? []);
    }
    setLoadingAccounts(false);
  }, [entiteId]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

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
      await loadAccounts();
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (account: AgentAccount) => {
    setEditing(account);
    setEditUsername(account.username);
    setEditPassword('');
  };

  const closeEditor = () => {
    if (editBusy) return;
    setEditing(null);
    setEditUsername('');
    setEditPassword('');
  };

  const saveAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const nextUsername = editUsername.trim().toLowerCase();
    if (!nextUsername && !editPassword) {
      toast.error('Modifiez l’identifiant ou saisissez un nouveau mot de passe.');
      return;
    }
    if (editPassword && editPassword.length < 8) {
      toast.error('Mot de passe de 8 caractères minimum.');
      return;
    }
    setEditBusy(true);
    try {
      const result = await postAdminJson<AgentAccountUpdatePayload>(
        '/api/auth/create-user?action=update-agent-account',
        {
          username: editing.username,
          newUsername: nextUsername,
          newPassword: editPassword,
          entiteId,
        },
      );
      if (!result.ok) {
        toast.error(result.error ?? 'Modification impossible.');
        return;
      }
      toast.success(
        result.data?.passwordChanged
          ? `Compte ${result.data.username ?? nextUsername} mis à jour (mot de passe réinitialisé).`
          : `Compte ${result.data?.username ?? nextUsername} renommé.`,
      );
      closeEditor();
      await loadAccounts();
    } finally {
      setEditBusy(false);
    }
  };

  return (
    <Panel
      title={`Comptes ${roleLabel}`}
      description={
        isDangote
          ? "Cet espace crée et gère les agents du 1er scan (entrée au restaurant, sans débit)."
          : "Cet espace crée et gère les agents du 2e scan (validation du repas, débit carte + budget)."
      }
      actions={
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => void loadAccounts()}
          disabled={loadingAccounts}
        >
          {loadingAccounts ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Actualiser
        </button>
      }
    >
      <div className="space-y-5">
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
            <Field label="Mot de passe initial" hint="8 caractères minimum. Il pourra être réinitialisé ici.">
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
              Seul cet espace peut modifier l’identifiant ou réinitialiser le mot de passe de ses agents.
            </p>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="flex items-center gap-2 text-sm font-black text-slate-900">
                <UserCog className="h-4 w-4" /> Comptes enregistrés
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {accounts.length} compte{accounts.length > 1 ? 's' : ''} {roleLabel.toLowerCase()}
                {accounts.length > 1 ? 's' : ''} dans cette entité.
              </p>
            </div>
            <StatusBadge tone={accounts.length > 0 ? 'green' : 'slate'}>
              {loadingAccounts ? 'Chargement' : `${accounts.length} actif${accounts.length > 1 ? 's' : ''}`}
            </StatusBadge>
          </div>

          {listError ? (
            <div className="px-4 py-4 text-sm text-rose-700">{listError}</div>
          ) : loadingAccounts ? (
            <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement des comptes…
            </div>
          ) : accounts.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">
              Aucun compte {roleLabel} pour le moment. Créez le premier ci-dessus.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Identifiant</th>
                    <th className="px-4 py-2.5">Rôle</th>
                    <th className="px-4 py-2.5">Créé le</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((account) => (
                    <tr key={account.username} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-slate-800">
                        {account.username}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={account.role === 'agent-dangote' ? 'amber' : 'green'}>
                          {account.role === 'agent-dangote' ? 'Agent Dangote' : "Agent MIAM'S"}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {account.createdAt ? formatDateFr(account.createdAt) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          className={secondaryButtonClass}
                          onClick={() => openEditor(account)}
                          title="Renommer ou réinitialiser le mot de passe"
                        >
                          <Pencil className="h-4 w-4" /> Gérer
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) closeEditor(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Gérer le compte {editing?.username}</DialogTitle>
            <DialogDescription>
              Modifiez l’identifiant de connexion et/ou réinitialisez le mot de passe de cet agent.
              Laissez le mot de passe vide pour ne pas le changer.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveAccount} className="space-y-4">
            <Field label="Identifiant de connexion">
              <input
                className={inputClass}
                value={editUsername}
                onChange={(event) => setEditUsername(event.target.value)}
                autoComplete="off"
                maxLength={24}
                required
              />
            </Field>
            <Field
              label="Nouveau mot de passe"
              hint="Facultatif. 8 caractères minimum s’il est renseigné."
            >
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className={`${inputClass} pl-9`}
                  type="text"
                  value={editPassword}
                  onChange={(event) => setEditPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="Laisser vide pour conserver l’actuel"
                />
              </div>
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className={secondaryButtonClass} onClick={closeEditor} disabled={editBusy}>
                Annuler
              </button>
              <button type="submit" className={primaryButtonClass} disabled={editBusy}>
                {editBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                Enregistrer
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
};

export default DangoteAgentAccountsPanel;
