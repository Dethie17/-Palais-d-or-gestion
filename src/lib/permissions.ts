import { PageName } from '@/types/menu';
import { UserRole } from '@/context/AuthContext';

// Matrice officielle des accès O RESTO — 4 espaces, 4 périmètres.
//   Parent    → un parcours continu (Accès Abonné) + profil
//   Superviseur → terrain cantine : menus, validation, réclamations, QR, utilisateurs…
//   Caissier  → comptoir : vente POS (scan QR carte élève), espace repas, historique
//   Espace ISM → pilotage : tableau de bord, finance, abonnés, utilisateurs, historique
// Règle de caisse : le Caissier tient seul la caisse (POS, encaissement,
// reçu, espace repas) ; le scan du QR élève au POS débite la carte
// prépayée de l'élève au lieu d'un paiement Wave par l'enfant.
// Le Superviseur n'a plus accès à la caisse. Menus, Paramètres et Établissements
// appartiennent au Superviseur (pas à l'Espace ISM).
// Référentiel des profils : src/lib/roleTasks.ts
const ISM_PAGES: PageName[] = [
  'dashboard', 'finance', 'subscriptions',
  'users', 'history', 'profile',
  'import-eleves',
  // Historique des paiements (parents ↔ école), paginé depuis la base.
  'paiements',
  // Les QR Cartes Student ne sont pas exposés à l'Espace ISM :
  // émission et impression restent côté Superviseur (terrain).
];
export const ISM_ROLES: UserRole[] = ['client', 'personnel', 'gestionnaire', 'admin'];
export const DANGOTE_ROLES: UserRole[] = ['rh', 'superviseur-dangote', 'employe-dangote', 'agent-dangote', 'agent-miams'];

export const ROLE_PAGES: Record<UserRole, PageName[]> = {
  // Parent : UN seul parcours continu (Accès Abonné). La page « Mon compte »
  // est retirée de l'espace parent.
  client: ['home', 'menus', 'children', 'subscription', 'qrcode', 'paymentsuccess', 'paymentfailure'],
  // Superviseur cantine : tout le terrain (menus, paramètres, établissements),
  // y compris les réclamations. La caisse (POS, encaissement, espace repas)
  // est réservée au Caissier. « Mon compte » est retiré de son périmètre.
  personnel: ['home', 'subscriptions', 'paiements', 'qrgallery', 'users', 'settings', 'menu', 'dashboard', 'paymentsuccess', 'paymentfailure'],
  // Caissier : POS uniquement (caisse, scan QR élève). « Mon compte » retiré.
  gestionnaire: ['pos', 'paymentsuccess', 'paymentfailure'],
  // Espace ISM : pilotage + suivi uniquement (sans menus/paramètres/établissements)
  admin: [...ISM_PAGES, 'paymentsuccess', 'paymentfailure'],
  // DCH Dangote : gestion employés, cartes repas, achats de talons et crédit.
  // La page « Entités » est retirée de TOUT l'espace Dangote.
  rh: ['dangote-rh', 'dangote-qrgallery', 'dangote-import-employes', 'dangote-budget-recharge', 'profile', 'paymentsuccess', 'paymentfailure'],
  'superviseur-dangote': ['dangote-superviseur', 'profile', 'paymentsuccess', 'paymentfailure'],
  'agent-dangote': ['dangote-agent-entree', 'profile', 'paymentsuccess', 'paymentfailure'],
  'agent-miams': ['dangote-agent-miams', 'profile', 'paymentsuccess', 'paymentfailure'],
  // Espace employé supprimé : le QR devient un bon de repas remis par la RH.
  'employe-dangote': ['profile', 'paymentsuccess', 'paymentfailure'],
};

export function canAccess(role: UserRole | undefined, page: PageName): boolean {
  if (!role) return false;
  return (ROLE_PAGES[role] ?? []).includes(page);
}

/**
 * Suppression définitive d'un parent : permise au Superviseur (cantine)
 * et au DG (Espace ISM) — la caisse (Caissier) n'efface jamais un compte.
 * Le serveur `/api/auth/delete-user` applique la même règle.
 */
export function peutSupprimerParent(role: UserRole | undefined): boolean {
  return role === 'personnel' || role === 'admin';
}

export const ROLE_LABEL: Record<UserRole, string> = {
  client: 'Parent',
  personnel: 'Superviseur',
  gestionnaire: 'Caissier',
  admin: 'Espace ISM',
  rh: 'Direction du Capital Humain',
  'superviseur-dangote': "MIAM'S MARKETS AND FOOD",
  'employe-dangote': 'Employé Dangote',
  'agent-dangote': 'Agent Dangote',
  'agent-miams': "Agent MIAM'S",
};

/** Libellés pro des modules pour les écrans "Périmètre d'accès". */
export const PAGE_LABEL: Record<PageName, string> = {
  home: 'Accueil',
  subscription: 'Abonnement',
  subscriptions: 'Abonnés & paiements',
  qrcode: 'Mon QR Code',
  qrgallery: 'QR Élèves',
  validation: 'Validation repas',
  users: 'Utilisateurs',
  settings: 'Paramètres',
  establishments: 'Établissements',
  history: 'Historique des commandes',
  dashboard: 'Tableau de bord',
  menu: 'Gestion du menu',
  menus: 'Menus',
  pos: 'Caisse (POS)',
  payment: 'Encaissement',
  receipt: 'Reçu',
  orders: 'Commandes',
  profile: 'Profil',
  children: 'Mes enfants',
  finance: 'Finance',
  menurecreation: 'Espace Repas',
  paymentsuccess: 'Paiement réussi',
  paymentfailure: 'Paiement échoué',
  reclamations: 'Réclamations',
  'import-eleves': 'Import',
  paiements: 'Historique des paiements',
  entities: 'Entités',
  'dangote-rh': 'Espace Direction du Capital Humain Dangote',
  'dangote-superviseur': "MIAM'S MARKETS AND FOOD",
  'dangote-qrgallery': 'Cartes employés',
  'dangote-import-employes': 'Import employés Dangote',
  'dangote-budget-recharge': 'Recharge budget Dangote',
  'dangote-agent-entree': 'Agent Dangote — Entrées',
  'dangote-agent-miams': "Agent MIAM'S — Validation",
};
