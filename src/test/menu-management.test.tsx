import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { AuthProvider } from '@/context/AuthContext';
import { RestoProvider } from '@/context/RestoContext';
import { ProductProvider } from '@/context/ProductContext';
import MenuManagement from '@/pages/MenuManagement';

function renderPage() {
  return render(
    <AuthProvider>
      <RestoProvider>
        <ProductProvider>
          <MenuManagement />
        </ProductProvider>
      </RestoProvider>
    </AuthProvider>,
  );
}

describe('Gestion du menu — publication hebdomadaire dès 3/5', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('autorise la publication dès 3 jours composés sur 5', () => {
    renderPage();

    const meals = screen.getAllByPlaceholderText(/Riz au poisson/);
    expect(meals).toHaveLength(5);

    const publish = screen.getByTestId('menu-publish') as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(screen.getByTestId('menu-week-count').textContent).toContain('0/5');

    fireEvent.change(meals[0], { target: { value: 'Riz au poisson' } });
    fireEvent.change(meals[1], { target: { value: 'Tacos' } });

    expect(screen.getByTestId('menu-week-count').textContent).toContain('2/5');
    expect(publish.disabled).toBe(true);

    fireEvent.change(meals[2], { target: { value: 'Pâtes' } });

    expect(screen.getByTestId('menu-week-count').textContent).toContain('3/5');
    expect(screen.getByTestId('menu-week-count').textContent).toContain('publication possible');
    expect(publish.disabled).toBe(false);

    fireEvent.change(meals[3], { target: { value: 'Yassa' } });
    fireEvent.change(meals[4], { target: { value: 'Mafé' } });

    expect(screen.getByTestId('menu-week-count').textContent).toContain('5/5');
    expect(publish.disabled).toBe(false);
  });
});
