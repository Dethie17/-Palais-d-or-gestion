import { describe, expect, it } from 'vitest';
import { canAccess, ROLE_PAGES } from '@/lib/permissions';
import { getRoleDef } from '@/lib/roleTasks';

describe('Bons repas Dangote — double validation', () => {
  it('chaque agent de terrain ne voit que son geste de service', () => {
    expect(canAccess('agent-dangote', 'dangote-agent-entree')).toBe(true);
    expect(canAccess('agent-dangote', 'dangote-agent-miams')).toBe(false);
    expect(canAccess('agent-dangote', 'dangote-rh')).toBe(false);
    expect(canAccess('agent-miams', 'dangote-agent-miams')).toBe(true);
    expect(canAccess('agent-miams', 'dangote-agent-entree')).toBe(false);
    expect(canAccess('agent-miams', 'dangote-rh')).toBe(false);
  });

  it('les agents gardent l’accès à leur profil pour changer le mot de passe initial', () => {
    expect(canAccess('agent-dangote', 'profile')).toBe(true);
    expect(canAccess('agent-miams', 'profile')).toBe(true);
  });

  it('l’espace employé et les codes PIN ne sont plus exposés', () => {
    const pages = Object.values(ROLE_PAGES).flat();
    expect(pages).not.toContain('dangote-codes-pin');
    expect(pages).not.toContain('dangote-employe');
  });

  it('les fiches de rôle décrivent les deux validations', () => {
    const entree = getRoleDef('agent-dangote');
    const miams = getRoleDef('agent-miams');
    expect(entree.tasks.some((task) => task.page === 'dangote-agent-entree')).toBe(true);
    expect(miams.tasks.some((task) => task.page === 'dangote-agent-miams')).toBe(true);
  });

  it('l’espace ISM n’a aucun accès aux espaces Dangote', () => {
    for (const page of ['dangote-rh', 'dangote-qrgallery', 'dangote-import-employes', 'dangote-budget-recharge', 'dangote-superviseur', 'dangote-agent-entree', 'dangote-agent-miams'] as const) {
      expect(canAccess('admin', page)).toBe(false);
    }
    expect(ROLE_PAGES.admin.some((page) => page.startsWith('dangote-'))).toBe(false);
  });
});
