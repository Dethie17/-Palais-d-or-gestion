import { useEffect, useState } from 'react';
import { useAuth, UserRole, getLoginLock } from '@/context/AuthContext';
import { isValidSnPhone } from '@/lib/wave';
import { formatCountdown } from '@/lib/authSecurity';
import { ROLE_DEFINITIONS } from '@/lib/roleTasks';
import OrestoLogo from '@/components/brand/OrestoLogo';
import {
  LogIn, AlertCircle, UserRound, LockKeyhole, Eye, EyeOff, ScanLine, UtensilsCrossed,
  ShoppingCart, LayoutDashboard, Settings, ShieldCheck, KeyRound, Loader2,
  ArrowRight, ArrowLeft, QrCode, Wallet, Smartphone, Building2, Users,
  type LucideIcon,
} from 'lucide-react';

const ROLE_ORDER: UserRole[] = ['client', 'personnel', 'gestionnaire', 'admin'];

const ENTITY_SPACES: Record<string, { label: string; roles: UserRole[]; roleLabels?: Partial<Record<UserRole, string>> }> = {
  'groupe-ism': { label: 'Groupe ISM', roles: ['client', 'personnel', 'gestionnaire', 'admin'] },
  'dangote': { label: 'Dangote', roles: ['rh', 'superviseur-dangote', 'employe-dangote'], roleLabels: { rh: 'Direction du Capital Humain', 'superviseur-dangote': "MIAM'S MARKETS AND FOOD", 'employe-dangote': 'Employé Dangote' } },
};

/** Points forts affichés sur chaque carte profil (100 % icônes Lucide). */
// « caissier » et « manager » sont d anciens rôles : ils ne font plus partie
// de UserRole, mais leurs libellés doivent rester affichables.
const ROLE_HIGHLIGHTS: Record<UserRole | 'caissier' | 'manager', { icon: LucideIcon; label: string }[]> = {
  client: [
    { icon: QrCode, label: 'QR personnel' },
    { icon: Wallet, label: 'Paiement Wave' },
  ],
  personnel: [
    { icon: ScanLine, label: 'Scan caméra' },
    { icon: UtensilsCrossed, label: 'Menus du jour' },
  ],
  gestionnaire: [
    { icon: ShoppingCart, label: 'Caisse POS' },
    { icon: LayoutDashboard, label: 'Tableau de bord' },
  ],
  admin: [
    { icon: LayoutDashboard, label: 'Rapports' },
    { icon: Settings, label: 'Caissiers' },
  ],
  caissier: [
    { icon: ScanLine, label: 'Scan caméra' },
    { icon: UtensilsCrossed, label: 'Menus du jour' },
  ],
  manager: [
    { icon: LayoutDashboard, label: 'Rapports' },
    { icon: Settings, label: 'Caissiers' },
  ],
  rh: [
    { icon: Building2, label: 'RH' },
  ],
  'superviseur-dangote': [
    { icon: UtensilsCrossed, label: 'Caisse' },
  ],
  'employe-dangote': [
    { icon: QrCode, label: 'Mon QR' },
  ],
};

/**
 * Accueil à cartes de profils.
 * - Parent : connexion par SON NUMÉRO DE TÉLÉPHONE uniquement (identifiant
  *   enregistré par l'Espace ISM). Aucune création de compte ici, aucun mot de passe.
 * - Personnel, caissier, DG : connexion par identifiants fournis par l'Espace ISM.
 */
const LoginPage = () => {
  const { login, loginParent, loginEmployee } = useAuth();
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<'groupe-ism' | 'dangote' | null>(() => {
    try {
      const stored = localStorage.getItem('selectedEntity');
      if (stored && Object.prototype.hasOwnProperty.call(ENTITY_SPACES, stored)) {
        return stored as 'groupe-ism' | 'dangote';
      }
      return null;
    } catch { return null; }
  });
  useEffect(() => { try { if (selectedEntity) localStorage.setItem('selectedEntity', selectedEntity); } catch { /* ignore */ } }, [selectedEntity]);
  // Verrouillage anti brute-force : compte à rebours live
  const [lockUntil, setLockUntil] = useState(0);
  const [lockLeft, setLockLeft] = useState('');

  useEffect(() => {
    if (!lockUntil) return;
    const tick = () => {
      const left = lockUntil - Date.now();
      if (left <= 0) {
        setLockUntil(0);
        setLockLeft('');
        setError('');
        return;
      }
      setLockLeft(formatCountdown(left));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lockUntil]);

  const isParent = selectedRole === 'client';
  const isEmployeeDangote = selectedRole === 'employe-dangote';
  const isStaff = selectedRole !== null && !isParent && !isEmployeeDangote;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (isParent) {
      if (!isValidSnPhone(username)) {
        setError('Numéro invalide : format Sénégal (ex : 77 123 45 67).');
        return;
      }
      setSubmitting(true);
      try {
        const result = await loginParent(username);
        if (!result.ok) setError(result.error ?? 'Connexion impossible.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (isEmployeeDangote) {
      if (!username.trim()) {
        setError('Matricule requis.');
        return;
      }
      setSubmitting(true);
      try {
        const result = await loginEmployee(username, pin);
        if (!result.ok) setError(result.error ?? 'Connexion impossible. Vérifiez votre matricule et votre code PIN.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!username || !password) {
      setError('Veuillez remplir tous les champs');
      return;
    }

    setSubmitting(true);
    try {
      const success = await login(username, password);
      if (!success) {
        const lock = getLoginLock(username);
        if (lock.locked) {
          setLockUntil(Date.now() + lock.retryInMs);
          setError(`Trop de tentatives. Réessayez dans ${formatCountdown(lock.retryInMs)}.`);
        } else {
          setError("Nom d'utilisateur ou mot de passe incorrect");
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const selectRole = (role: UserRole) => {
    setSelectedRole(role);
    // Champs toujours vides : chacun saisit Son identifiant.
    // Parent = son numéro (créé par l'Espace ISM) ; staff = identifiants de l'Espace ISM.
    setUsername('');
    setPin('');
    setPassword('');
    setError('');
    setLockUntil(0);
  };

  const backToRoles = () => {
    setSelectedRole(null);
    setUsername('');
    setPin('');
    setPassword('');
    setError('');
    setLockUntil(0);
  };

  const backToEntities = () => {
    try { localStorage.removeItem('selectedEntity'); } catch { /* ignore */ }
    setSelectedEntity(null);
    backToRoles();
  };

  const activeRole = selectedRole ? ROLE_DEFINITIONS[selectedRole] : null;

  if (!selectedEntity) {
    return (
      <div className="min-h-screen bg-slate-950 text-white relative overflow-hidden">
        <div className="relative max-w-6xl mx-auto px-4 py-10 md:py-14">
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-3 bg-white rounded-3xl px-5 py-3 shadow-2xl">
              <OrestoLogo variant="mark" imgClassName="w-12 h-12 object-contain" />
              <span className="text-left">
                <span className="block text-xl font-black tracking-tight leading-none"><span className="text-green-700">O</span> <span className="text-slate-900">RESTO</span></span>
                <span className="block text-[11px] text-slate-500 font-medium">Choix de l'entité</span>
              </span>
            </div>
          </div>
          <p className="text-center text-sm font-semibold text-slate-300 mb-4 uppercase tracking-widest">Quelle entité ?</p>
          <div className="grid sm:grid-cols-2 gap-6 max-w-4xl mx-auto">
            {Object.entries(ENTITY_SPACES).map(([slug, info]) => (
              <button
                key={slug}
                onClick={() => setSelectedEntity(slug as 'groupe-ism' | 'dangote')}
                className="group relative overflow-hidden rounded-3xl shadow-2xl transition-all duration-300 hover:scale-[1.02] border border-slate-200 h-64"
              >
                <img
                  src={slug === 'groupe-ism' ? '/logos/ism.png' : '/logos/dangote.png'}
                  alt={info.label}
                  className="absolute inset-0 w-full h-full object-contain bg-white p-6"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-6">
                  <h2 className="text-2xl font-black text-white">{info.label}</h2>
                  <span className="mt-2 inline-flex items-center gap-2 text-sm font-bold text-green-300 group-hover:gap-3 transition-all">
                    Accéder <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!selectedRole) {
    return (
      <div className="min-h-screen bg-slate-950 text-white relative overflow-hidden">
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-green-700/30 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -right-24 w-[28rem] h-[28rem] bg-slate-600/20 rounded-full blur-3xl" />

        <div className="relative max-w-6xl mx-auto px-4 py-10 md:py-14">
          <button
            type="button"
            onClick={backToEntities}
            className="mb-4 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-white/80 hover:bg-white/10 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Changer d'entité
          </button>
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-3 bg-white rounded-3xl px-5 py-3 shadow-2xl">
              <OrestoLogo variant="mark" imgClassName="w-12 h-12 object-contain" />
              <span className="text-left">
                <span className="block text-xl font-black tracking-tight leading-none"><span className="text-green-700">O</span> <span className="text-slate-900">RESTO</span></span>
                <span className="block text-[11px] text-slate-500 font-medium">Cantine scolaire</span>
              </span>
            </div>
          </div>

          {/* Choix du profil */}
          <p className="text-center text-sm font-semibold text-slate-300 mb-4 uppercase tracking-widest">Qui êtes-vous ?</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {ENTITY_SPACES[selectedEntity!].roles.map((id) => {
              const r = ROLE_DEFINITIONS[id];
              const RoleIcon = r.icon;
              const label = ENTITY_SPACES[selectedEntity!].roleLabels?.[id] ?? r.title;
              return (
                <button
                  key={r.role}
                  onClick={() => selectRole(r.role)}
                  className="group text-center bg-white/5 backdrop-blur border border-white/10 rounded-3xl p-6 transition-all duration-300 hover:scale-[1.03] hover:bg-white/10 ring-2 ring-transparent hover:ring-green-400"
                >
                  <div className={`w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br ${r.color} flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform`}>
                    <RoleIcon className="w-8 h-8 text-white" />
                  </div>
                  <h2 className="text-xl font-bold mt-4">{label}</h2>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2 min-h-8">{r.mission}</p>
                  <div className="mt-3 flex items-center justify-center gap-2">
                    {ROLE_HIGHLIGHTS[r.role].map((h) => (
                      <span key={h.label} className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/10 border border-white/10 text-slate-200">
                        <h.icon className="w-3 h-3" /> {h.label}
                      </span>
                    ))}
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-white/90 group-hover:gap-2 transition-all">
                    Entrer <ArrowRight className="w-4 h-4" />
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-center text-xs text-slate-500 mt-6">O RESTO — Écoles & entreprises • Thiès, Sénégal</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 relative overflow-hidden">
      <div className={`absolute -top-32 -right-24 w-96 h-96 rounded-full blur-3xl bg-gradient-to-br ${activeRole?.color ?? 'from-green-600 to-slate-600'} opacity-20`} />
      <div className="relative w-full max-w-md">
        <div className="bg-white rounded-3xl shadow-2xl overflow-hidden animate-scale-in">
          {/* Bandeau profil */}
          <div className={`bg-gradient-to-r ${activeRole?.color ?? 'from-green-600 to-slate-600'} px-6 pt-5 pb-6 text-white relative overflow-hidden`}>
            <div className="absolute -right-10 -top-10 w-44 h-44 bg-white/10 rounded-full blur-2xl" />
            <div className="relative mb-4 flex items-center justify-between gap-3">
              <button
                onClick={backToRoles}
                className="text-[13px] text-white/85 hover:text-white flex items-center gap-1.5 font-semibold transition-colors"
              >
                <ArrowLeft className="w-4 h-4" /> Changer de profil
              </button>
              <button
                onClick={backToEntities}
                className="text-[13px] text-white/85 hover:text-white flex items-center gap-1.5 font-semibold transition-colors"
              >
                <Building2 className="w-4 h-4" /> Changer d'entité
              </button>
            </div>
            <div className="relative flex items-center gap-3">
              <span className="w-14 h-14 rounded-2xl bg-white/20 border border-white/25 shadow-lg flex items-center justify-center flex-shrink-0">
                {activeRole && <activeRole.icon className="w-7 h-7 text-white" />}
              </span>
              <span className="min-w-0">
                <span className="block text-xl font-extrabold leading-tight">{activeRole?.title}</span>
                <span className="block text-xs text-white/80 mt-0.5 leading-snug">{activeRole?.mission}</span>
              </span>
            </div>
            {activeRole && (
              <div className="relative mt-3 flex flex-wrap gap-1.5">
                {ROLE_HIGHLIGHTS[activeRole.role].map((h) => (
                  <span key={h.label} className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/15 border border-white/20">
                    <h.icon className="w-3 h-3" /> {h.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleLogin} className="p-6 md:p-8 space-y-5">
            {error && (
              <div role="alert" aria-live="assertive" className="bg-red-50 border-2 border-red-200 rounded-xl p-4 flex items-center gap-3 text-red-700 animate-shake">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <p className="text-sm font-medium">{lockUntil ? `Trop de tentatives. Réessayez dans ${lockLeft}.` : error}</p>
              </div>
            )}

            {isParent ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 flex-shrink-0 text-slate-400" />
                Accès parent : votre numéro enregistré à la cantine. Aucun mot de passe.
              </p>
            ) : (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 flex-shrink-0 text-slate-400" />
                {isEmployeeDangote
                  ? 'Identifiez-vous avec votre matricule et le code PIN fourni par la RH.'
                  : 'Identifiants fournis par la Direction (Paramètres → Comptes).'}
              </p>
            )}

            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-slate-400">
              <KeyRound className="w-3.5 h-3.5" /> {isParent ? 'Votre numéro' : isEmployeeDangote ? 'Votre matricule' : 'Identifiants'}
            </p>

            <div>
              <label htmlFor="login-username" className="block text-sm font-semibold text-slate-700 mb-2">
                {isParent ? 'Numéro de téléphone' : isEmployeeDangote ? 'Matricule' : "Nom d'utilisateur"}
              </label>
              <div className="relative">
                {isParent
                  ? <Smartphone className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  : <UserRound className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />}
                <input
                  id="login-username"
                  type={isParent ? 'tel' : 'text'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete={isParent ? 'tel' : 'username'}
                  maxLength={isParent ? 16 : 32}
                  spellCheck={false}
                  inputMode={isParent ? 'tel' : undefined}
                  className="w-full pl-12 pr-4 py-3 rounded-xl border-2 border-slate-200 text-slate-800 focus:ring-2 focus:ring-green-600/30 focus:border-green-600 outline-none transition-all"
                  placeholder={isParent ? '77 123 45 67' : isEmployeeDangote ? 'Ex : 10082877' : 'Votre nom d’utilisateur'}
                  required
                />
              </div>
              {isParent && (
                <p className="mt-1 text-xs text-slate-400">
                  Le numéro que vous avez communiqué à la cantine. Pour le modifier, adressez-vous à l'Espace ISM.
                </p>
              )}
            </div>

            {isEmployeeDangote && (
              <div>
                <label htmlFor="login-pin" className="block text-sm font-semibold text-slate-700 mb-2">
                  Code PIN <span className="font-normal text-slate-400">(si activé par la RH)</span>
                </label>
                <div className="relative">
                  <LockKeyhole className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-pin"
                    type="password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    autoComplete="off"
                    inputMode="numeric"
                    maxLength={6}
                    className="w-full pl-12 pr-4 py-3 rounded-xl border-2 border-slate-200 text-slate-800 tracking-[0.4em] focus:ring-2 focus:ring-green-600/30 focus:border-green-600 outline-none transition-all"
                    placeholder="••••••"
                  />
                </div>
              </div>
            )}

            {isStaff && (
              <div>
                <label htmlFor="login-password" className="block text-sm font-semibold text-slate-700 mb-2">
                  Mot de passe
                </label>
                <div className="relative">
                  <LockKeyhole className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    maxLength={72}
                    className="w-full pl-12 pr-12 py-3 rounded-xl border-2 border-slate-200 text-slate-800 focus:ring-2 focus:ring-green-600/30 focus:border-green-600 outline-none transition-all"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    title={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !!lockUntil}
              className={`w-full py-4 bg-gradient-to-r ${activeRole?.color ?? 'from-green-600 to-slate-600'} text-white rounded-xl font-bold text-lg hover:shadow-lg transition-all hover:scale-[1.02] disabled:opacity-70 disabled:hover:scale-100 flex items-center justify-center gap-2`}
            >
              {submitting
                ? <Loader2 className="w-5 h-5 animate-spin" />
                : lockUntil ? <LockKeyhole className="w-5 h-5" /> : <LogIn className="w-5 h-5" />}
              {submitting ? 'Connexion…' : lockUntil ? `Réessayez dans ${lockLeft}` : 'Entrer dans O RESTO'}
            </button>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pt-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Vous restez connecté — déconnectez-vous sur appareil partagé
            </p>
          </form>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
