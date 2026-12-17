import { PageName } from '@/types/menu';
import { useAuth, UserRole } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import OrestoLogo from '@/components/brand/OrestoLogo';
import {
  LayoutDashboard,
  UtensilsCrossed,
  ShoppingCart,
  Receipt,
  Home,
  ScanLine,
  Users,
  ClipboardList,
  Settings,
  Building2,
  MessageSquareWarning,
  FileSpreadsheet,
  Banknote,
  QrCode,
  LogOut,
  UserRound,
  ArrowLeftRight,
  BadgeCheck,
  Wallet,
} from 'lucide-react';

/**
 * Barre supérieure horizontale des espaces (Superviseur, Caissier, Espace ISM).
 * Brand + navigation horizontale des sections + Déconnexion immédiate en haut
 * à droite. L'espace parent (client) a sa propre barre dans EspaceParentPage.
 */
const NAV: { page: PageName; label: string; icon: React.ReactNode; roles: UserRole[] }[] = [
  { page: 'home', label: 'Accueil', icon: <Home aria-hidden className="w-4 h-4" />, roles: ['personnel'] },
  { page: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard aria-hidden className="w-4 h-4" />, roles: ['personnel', 'admin'] },
  { page: 'validation', label: 'Validation repas', icon: <ScanLine aria-hidden className="w-4 h-4" />, roles: ['gestionnaire'] },
  { page: 'menu', label: 'Gestion du menu', icon: <ClipboardList aria-hidden className="w-4 h-4" />, roles: ['personnel', 'gestionnaire'] },
  { page: 'subscriptions', label: 'Abonnés & paiements', icon: <Users aria-hidden className="w-4 h-4" />, roles: ['personnel', 'admin'] },

  { page: 'qrgallery', label: 'QR Code', icon: <QrCode aria-hidden className="w-4 h-4" />, roles: ['personnel', 'gestionnaire'] },
  { page: 'users', label: 'Utilisateurs', icon: <Users aria-hidden className="w-4 h-4" />, roles: ['personnel', 'admin'] },
  { page: 'import-eleves', label: 'Import', icon: <FileSpreadsheet aria-hidden className="w-4 h-4" />, roles: ['admin'] },
  { page: 'entities', label: 'Entités', icon: <Building2 aria-hidden className="w-4 h-4" />, roles: ['personnel'] },
  { page: 'dangote-rh', label: 'Espace RH', icon: <Building2 aria-hidden className="w-4 h-4" />, roles: ['rh', 'admin'] },
  { page: 'dangote-budget-recharge', label: 'Recharge budget', icon: <Wallet aria-hidden className="w-4 h-4" />, roles: ['rh', 'admin'] },
  { page: 'dangote-qrgallery', label: 'Cartes employés', icon: <QrCode aria-hidden className="w-4 h-4" />, roles: ['rh'] },
  { page: 'profile', label: 'Mon compte', icon: <UserRound aria-hidden className="w-4 h-4" />, roles: ['admin', 'rh', 'superviseur-dangote', 'agent-dangote', 'agent-miams'] },
  { page: 'dangote-superviseur', label: "MIAM'S MARKETS AND FOOD", icon: <UtensilsCrossed aria-hidden className="w-4 h-4" />, roles: ['superviseur-dangote'] },
  { page: 'dangote-agent-entree', label: 'Scan entrée', icon: <ScanLine aria-hidden className="w-4 h-4" />, roles: ['agent-dangote'] },
  { page: 'dangote-agent-miams', label: 'Validation repas', icon: <BadgeCheck aria-hidden className="w-4 h-4" />, roles: ['agent-miams'] },
  { page: 'establishments', label: 'Établissements', icon: <Building2 aria-hidden className="w-4 h-4" />, roles: [] },
  { page: 'settings', label: 'Paramètres', icon: <Settings aria-hidden className="w-4 h-4" />, roles: ['personnel'] },
  { page: 'finance', label: 'Finance', icon: <Banknote aria-hidden className="w-4 h-4" />, roles: ['admin'] },
  { page: 'paiements', label: 'Historique paiements', icon: <Receipt aria-hidden className="w-4 h-4" />, roles: ['personnel', 'admin'] },
  { page: 'pos', label: 'Vente (POS)', icon: <ShoppingCart aria-hidden className="w-4 h-4" />, roles: ['gestionnaire'] },

];

const SpaceTopNav = ({ currentPage, onNavigate }: { currentPage: PageName; onNavigate: (page: PageName) => void }) => {
  const { user, logout } = useAuth();
  const items = user
    ? NAV.filter((item) => item.roles.includes(user.role) && canAccess(user.role, item.page))
    : [];
  const isClient = user?.role === 'client';
  if (isClient || !user) return null;

  const switchEntity = () => {
    try { localStorage.removeItem('selectedEntity'); } catch { /* ignore */ }
    void logout();
  };

  return (
    <>
    <header className="hidden md:block sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200/80 shadow-sm" data-testid="space-topnav">
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex items-center gap-3">
        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="w-9 h-9 rounded-xl bg-white border flex items-center justify-center overflow-hidden">
            <OrestoLogo variant="mark" imgClassName="w-full h-full object-contain" />
          </div>
          <p className="font-black tracking-tight text-slate-900 text-sm hidden md:block">
          </p>
        </div>

        <nav aria-label="Navigation de l'espace" className="flex items-center gap-1 overflow-x-auto min-w-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {items.map((item) => {
            const isActive = currentPage === item.page;
            return (
              <button
                key={item.page}
                onClick={() => onNavigate(item.page)}
                aria-current={isActive ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] whitespace-nowrap rounded-full text-xs font-bold transition-colors ${
                  isActive
                    ? 'bg-green-700 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>

        <button
          onClick={switchEntity}
          data-testid="space-switch-entity"
          title="Changer d'entité (reconnexion)"
          className="ml-auto flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl border-2 border-slate-200 text-xs font-black text-slate-700 hover:border-green-300 hover:text-green-800 hover:bg-green-50 transition-colors"
        >
          <ArrowLeftRight aria-hidden className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Changer d'entité</span>
        </button>

        <button
          onClick={() => void logout()}
          data-testid="space-logout"
          className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl border-2 border-slate-200 text-xs font-black text-slate-700 hover:border-red-300 hover:text-red-600 hover:bg-red-50 transition-colors"
        >
          <LogOut aria-hidden className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Déconnexion</span>
        </button>
      </div>
    </header>
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200/80 shadow-lg" data-testid="space-bottomnav">
      <div className="flex gap-1 overflow-x-auto px-2 py-2">
        {items.map((item) => (
          <button
            key={item.page}
            onClick={() => onNavigate(item.page)}
            className={`flex flex-col items-center justify-center min-w-[72px] px-2 py-1.5 rounded-xl text-[10px] font-bold transition-colors ${
              currentPage === item.page ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <span className="mb-0.5">{item.icon}</span>
            <span className="truncate max-w-[68px]">{item.label}</span>
          </button>
        ))}
        <button
          onClick={switchEntity}
          className="flex flex-col items-center justify-center min-w-[96px] px-2 py-1.5 rounded-xl text-[10px] font-bold text-slate-700 hover:bg-slate-100 transition-colors"
        >
          <ArrowLeftRight aria-hidden className="w-4 h-4 mb-0.5" />
          <span className="leading-tight text-center">Changer d'entité</span>
        </button>
        <button
          onClick={logout}
          className="flex flex-col items-center justify-center min-w-[72px] px-2 py-1.5 rounded-xl text-[10px] font-bold text-red-600 hover:bg-red-50 transition-colors"
        >
          <LogOut aria-hidden className="w-4 h-4 mb-0.5" />
          <span>Déconnexion</span>
        </button>
      </div>
    </nav>
    </>
  );
};

export default SpaceTopNav;
