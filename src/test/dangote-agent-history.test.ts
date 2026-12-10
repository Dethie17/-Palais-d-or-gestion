import { describe, expect, it } from 'vitest';
import { agentRolesForCaller, callerMayCreateAgentRole, UPDATE_ACCOUNT_ROLES } from '../../api/_lib/session';
import { dangoteEmployeeHistoryCsvLines } from '@/lib/dangote';
import type { DangoteEmploye, DangoteEntree, DangoteRepas } from '@/types/dangote';

describe('Gestion des agents Dangote par espace', () => {
  it('la DCH ne crée que les agents Dangote', () => {
    expect(callerMayCreateAgentRole('rh', 'agent-dangote')).toBe(true);
    expect(callerMayCreateAgentRole('rh', 'agent-miams')).toBe(false);
    expect(callerMayCreateAgentRole('rh', 'rh')).toBe(false);
  });

  it("MIAM'S ne crée que les agents MIAM'S", () => {
    expect(callerMayCreateAgentRole('superviseur-dangote', 'agent-miams')).toBe(true);
    expect(callerMayCreateAgentRole('superviseur-dangote', 'agent-dangote')).toBe(false);
  });

  it('seul l’admin garde la main sur les deux agents', () => {
    expect(callerMayCreateAgentRole('admin', 'agent-dangote')).toBe(true);
    expect(callerMayCreateAgentRole('admin', 'agent-miams')).toBe(true);
    expect(callerMayCreateAgentRole('agent-dangote', 'agent-dangote')).toBe(false);
    expect(callerMayCreateAgentRole('agent-miams', 'agent-miams')).toBe(false);
  });

  it('réserve la gestion des agents à leur espace métier', () => {
    expect(agentRolesForCaller('rh')).toEqual(['agent-dangote']);
    expect(agentRolesForCaller('superviseur-dangote')).toEqual(['agent-miams']);
    expect(agentRolesForCaller('admin')).toEqual(['agent-dangote', 'agent-miams']);
    expect(agentRolesForCaller('agent-dangote')).toEqual([]);
    expect(agentRolesForCaller('agent-miams')).toEqual([]);
  });

  it('interdit aux agents de modifier eux-mêmes leurs identifiants', () => {
    expect(UPDATE_ACCOUNT_ROLES).not.toContain('agent-dangote');
    expect(UPDATE_ACCOUNT_ROLES).not.toContain('agent-miams');
  });
});

describe('Export CSV de l’historique employé', () => {
  const employe = {
    nom: 'DIOP',
    prenom: 'Awa',
    matricule: 'D-001',
    service: 'Production',
  } satisfies Pick<DangoteEmploye, 'nom' | 'prenom' | 'matricule' | 'service'>;

  const repas = [
    {
      id: 'repas-1',
      date_jour: '2026-01-05',
      type_repas: 'standard',
      prix: 1400,
      subvention_appliquee: 750,
      retenue_salaire: 650,
      statut: 'valide',
      reference: 'BON-001',
      superviseur_username: 'agent.miams',
      created_at: '2026-01-05T12:30:00',
      annule_le: null,
      motif_annulation: null,
    },
    {
      id: 'repas-2',
      date_jour: '2026-01-06',
      type_repas: 'premium',
      prix: 2300,
      subvention_appliquee: 750,
      retenue_salaire: 1550,
      statut: 'annule',
      reference: 'BON-002',
      superviseur_username: 'agent.miams',
      created_at: '2026-01-06T13:00:00',
      annule_le: '2026-01-06T14:00:00',
      motif_annulation: 'Erreur de scan',
    },
  ] as unknown as DangoteRepas[];

  const entrees = [
    {
      date_jour: '2026-01-05',
      scanne_le: '2026-01-05T12:15:00',
      scanne_par_username: 'agent.entree',
    },
  ] as unknown as DangoteEntree[];

  it('exporte l’identité, tous les mois et la double validation', () => {
    const lines = dangoteEmployeeHistoryCsvLines(employe, repas, entrees);

    expect(lines[0]).toHaveLength(21);
    expect(lines).toHaveLength(3);
    expect(lines[1][0]).toBe('DIOP');
    expect(lines[1][1]).toBe('Awa');
    expect(lines[1][2]).toBe('D-001');
    expect(lines[1][3]).toBe('Production');
    expect(lines[1][4]).toBe('2026-01');
    expect(lines[1][6]).toBe('2026-01-05');
    expect(lines[1][11]).toBe('650');
    expect(lines[1][12]).toBe('Validé');
    expect(lines[1][14]).toContain('05/01/2026');
    expect(lines[1][15]).toBe('agent.entree');
    expect(lines[1][16]).toBe('agent.miams');
    expect(lines[1][19]).toBe('1');
    expect(lines[1][20]).toBe('1');
  });

  it('conserve les annulations avec leur motif et leur date', () => {
    const lines = dangoteEmployeeHistoryCsvLines(employe, repas, entrees);

    expect(lines[2][12]).toBe('Annulé');
    expect(lines[2][17]).toContain('06/01/2026');
    expect(lines[2][18]).toBe('Erreur de scan');
    expect(lines[2][19]).toBe('1');
    expect(lines[2][20]).toBe('1');
  });
});
