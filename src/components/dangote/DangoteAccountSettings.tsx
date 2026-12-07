import { useState } from 'react';
import { KeyRound, Loader2, Save, UserRound } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Field, inputClass, Panel, primaryButtonClass } from './DangoteUI';

type Notice = { tone: 'success' | 'error'; text: string };

const DangoteAccountSettings = () => {
  const { user, changeUsername, changePassword } = useAuth();
  const [username, setUsername] = useState('');
  const [usernamePassword, setUsernamePassword] = useState('');
  const [usernameSaving, setUsernameSaving] = useState(false);
  const [usernameNotice, setUsernameNotice] = useState<Notice | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<Notice | null>(null);

  const submitUsername = async (event: React.FormEvent) => {
    event.preventDefault();
    setUsernameNotice(null);
    setUsernameSaving(true);
    try {
      const result = await changeUsername(username, usernamePassword);
      if (result.ok) {
        setUsername('');
        setUsernamePassword('');
        setUsernameNotice({ tone: 'success', text: 'Identifiant mis à jour. Utilisez-le dès votre prochaine connexion.' });
      } else {
        setUsernameNotice({ tone: 'error', text: result.error ?? 'Modification de l’identifiant impossible.' });
      }
    } finally {
      setUsernameSaving(false);
    }
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordNotice(null);
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ tone: 'error', text: 'Les nouveaux mots de passe ne correspondent pas.' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordNotice({ tone: 'error', text: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }
    setPasswordSaving(true);
    try {
      const result = await changePassword(currentPassword, newPassword);
      if (result.ok) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPasswordNotice({ tone: 'success', text: 'Mot de passe modifié avec succès.' });
      } else {
        setPasswordNotice({ tone: 'error', text: result.error ?? 'Modification du mot de passe impossible.' });
      }
    } finally {
      setPasswordSaving(false);
    }
  };

  if (!user) return null;

  const noticeClass = (notice: Notice) => notice.tone === 'success'
    ? 'rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-700'
    : 'rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-700';

  return (
    <Panel title="Mon compte" description="Modifiez votre identifiant et votre mot de passe de connexion.">
      <div className="space-y-6">
        <form onSubmit={submitUsername} className="space-y-3">
          <div className="flex items-center gap-2">
            <UserRound className="h-4 w-4 text-slate-500" />
            <p className="text-sm font-black text-slate-800">Identifiant de connexion</p>
          </div>
          <p className="text-xs text-slate-500">
            Identifiant actuel : <strong className="text-slate-700">{user.username}</strong>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nouvel identifiant" hint="3 à 24 caractères : lettres, chiffres, point, tiret ou underscore.">
              <input
                className={inputClass}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                maxLength={24}
                spellCheck={false}
                required
              />
            </Field>
            <Field label="Mot de passe actuel">
              <input
                className={inputClass}
                type="password"
                value={usernamePassword}
                onChange={(event) => setUsernamePassword(event.target.value)}
                autoComplete="current-password"
                maxLength={72}
                required
              />
            </Field>
          </div>
          {usernameNotice ? <p role="status" className={noticeClass(usernameNotice)}>{usernameNotice.text}</p> : null}
          <button type="submit" className={primaryButtonClass} disabled={usernameSaving}>
            {usernameSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Enregistrer l’identifiant
          </button>
        </form>

        <form onSubmit={submitPassword} className="space-y-3 border-t border-slate-100 pt-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-slate-500" />
            <p className="text-sm font-black text-slate-800">Mot de passe</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Mot de passe actuel">
              <input
                className={inputClass}
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                maxLength={72}
                required
              />
            </Field>
            <Field label="Nouveau mot de passe" hint="8 caractères minimum.">
              <input
                className={inputClass}
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                maxLength={72}
                minLength={8}
                required
              />
            </Field>
            <Field label="Confirmer le mot de passe">
              <input
                className={inputClass}
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                maxLength={72}
                required
              />
            </Field>
          </div>
          {passwordNotice ? <p role="status" className={noticeClass(passwordNotice)}>{passwordNotice.text}</p> : null}
          <button type="submit" className={primaryButtonClass} disabled={passwordSaving}>
            {passwordSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            Changer le mot de passe
          </button>
        </form>
      </div>
    </Panel>
  );
};

export default DangoteAccountSettings;
