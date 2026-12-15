import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { AuthProvider } from '@/context/AuthContext';
import { RestoProvider, useResto } from '@/context/RestoContext';
import { ProductProvider } from '@/context/ProductContext';
import EspaceParentPage from '@/pages/EspaceParentPage';
import { localDateKey, menuDateLabel, weekDates } from '@/lib/menuDates';

const WEEK_KEY = 'o-resto-weeklymenus-v3';
const WEEK = weekDates();

function seedPublishedWeek() {
  localStorage.setItem(WEEK_KEY, JSON.stringify([
    { day: WEEK[0], name: 'Menu Lundi', description: '', items: [{ name: 'Riz', price: 800 }, { name: 'Jus', price: 500 }] },
    { day: WEEK[1], name: 'Menu Mardi', description: '', items: [{ name: 'Pâtes', price: 900 }] },
    { day: WEEK[2], name: '', description: '', items: [] },
    { day: WEEK[3], name: '', description: '', items: [] },
    { day: WEEK[4], name: '', description: '', items: [] },
  ]));
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  // La session ne se règle plus ici : elle vient du serveur d'authentification
  // (voir src/test/setup.ts). Écrire `o-resto-current-user` dans localStorage
  // ne connecterait plus personne — c'est exactement le contournement que le
  // durcissement interdit.
  localStorage.setItem('o-resto-parentprofiles-v1', JSON.stringify([
    { parentUsername: 'client', firstName: 'Awa', lastName: 'Diallo', phone: '771234567', updatedAt: new Date().toISOString() },
  ]));
});

function seedChild() {
  function Seeder() {
    const api = useResto();
    (window as unknown as { __api?: unknown }).__api = api;
    return null;
  }
  render(
    <AuthProvider>
      <RestoProvider>
        <Seeder />
      </RestoProvider>
    </AuthProvider>,
  );
  const api = (window as unknown as { __api: ReturnType<typeof useResto> }).__api;
  act(() => {
    api.saveParentProfile('client', 'Awa', 'Diallo', '771234567');
    api.addChild('client', 'Moussa', 'Diallo', 'CE2', 'primaire');
  });
  cleanup();
}

function renderPage() {
  render(
    <AuthProvider>
      <RestoProvider>
        <ProductProvider>
          <EspaceParentPage />
        </ProductProvider>
      </RestoProvider>
    </AuthProvider>,
  );
}

describe('EspaceParentPage render (repro crash childId)', () => {
  it('rend les sections de l’Accès Abonné sans planter (semaine publiée)', async () => {
    seedPublishedWeek();
    seedChild();
    // Le seed enfant réinitialise le provider : republier la semaine après.
    seedPublishedWeek();
    renderPage();
    // `findBy…` et non `getBy…` : le profil est désormais résolu de façon
    // asynchrone (session serveur → lecture du rôle en base). Au premier
    // rendu, l'écran affiche encore « Chargement… ».
    await screen.findByTestId('section-payer-abonnement');
    expect(screen.getByText('Payer l’abonnement')).toBeTruthy();
    expect(screen.getAllByText(/Menu du jour/).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Kiosque/)).toBeNull();
    expect(screen.getByText(/Historique des dépenses/)).toBeTruthy();
  });

  it('menu du jour de la semaine courante affiché par défaut (consultation seule)', async () => {
    seedChild();
    seedPublishedWeek();
    renderPage();
    // La nouvelle UX ne montre que le menu du jour (jour courant s'il est
    // composé, sinon le premier jour publié de la semaine en cours).
    await screen.findByText(/Menu du jour — /);
    const todayKey = localDateKey();
    const expectedDay = todayKey === WEEK[0] || todayKey === WEEK[1] ? todayKey : WEEK[0];
    expect(screen.getByText(new RegExp(`Menu du jour — ${menuDateLabel(expectedDay)}`))).toBeTruthy();
    expect(screen.queryByText(/Menu (Élève|Gourmand|Petit Budget|Goûter|Burger)/)).toBeNull();
  });

  it('semaine explicitement vidée par le Personnel (bel état vide)', async () => {
    const emptyWeek = WEEK.map((day) => ({ day, name: '', description: '', items: [] }));
    localStorage.setItem(WEEK_KEY, JSON.stringify(emptyWeek));
    seedChild();
    // Le seed enfant ne touche pas aux menus : la semaine vidée survit.
    localStorage.setItem(WEEK_KEY, JSON.stringify(emptyWeek));
    renderPage();
    await screen.findByText(/Menus en préparation/);
    expect(screen.getByText(/semaine n’est pas publiée/)).toBeTruthy();
  });

  it('supporte un paiement distant sans abonnement lié (pas de crash childId)', async () => {
    localStorage.setItem('o-resto-payments-v1', JSON.stringify([
      { id: 'P-DANGLING', amount: 1900, method: 'balance', status: 'paid', reference: 'PAY-X', createdAt: new Date().toISOString(), clientUsername: 'client' },
    ]));
    seedChild();
    // Le paiement pré-existant doit survivre au seed (addChild ne touche pas aux paiements)
    renderPage();
    await screen.findByText(/Historique des dépenses/);
    // Le pavé « Abonnement » (et son titre) coexiste désormais avec la
    // section de paiement en haut de page : une occurrence suffit.
    expect(screen.getAllByText(/^Abonnement$/).length).toBeGreaterThanOrEqual(1);
  });
});
