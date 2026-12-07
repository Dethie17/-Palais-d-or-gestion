import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DangoteAccountSettings from '@/components/dangote/DangoteAccountSettings';

const mocks = vi.hoisted(() => ({
  changeUsername: vi.fn(async () => ({ ok: true as const })),
  changePassword: vi.fn(async () => ({ ok: true as const })),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { username: 'superviseur', role: 'superviseur-dangote' },
    changeUsername: mocks.changeUsername,
    changePassword: mocks.changePassword,
  }),
}));

describe('DangoteAccountSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('modifie l’identifiant avec le mot de passe actuel', async () => {
    render(<DangoteAccountSettings />);
    fireEvent.change(screen.getByLabelText(/Nouvel identifiant/), { target: { value: 'nouveau-sup' } });
    fireEvent.change(screen.getAllByLabelText(/Mot de passe actuel/)[0], {
      target: { value: 'ancien123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer l’identifiant/ }));

    await waitFor(() => expect(mocks.changeUsername).toHaveBeenCalledWith('nouveau-sup', 'ancien123'));
    expect(await screen.findByText(/Identifiant mis à jour/)).toBeTruthy();
  });

  it('modifie le mot de passe avec confirmation', async () => {
    render(<DangoteAccountSettings />);
    fireEvent.change(screen.getAllByLabelText(/Mot de passe actuel/)[1], {
      target: { value: 'ancien123' },
    });
    fireEvent.change(screen.getByLabelText(/Nouveau mot de passe/), {
      target: { value: 'nouveau123' },
    });
    fireEvent.change(screen.getByLabelText(/Confirmer le mot de passe/), {
      target: { value: 'nouveau123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Changer le mot de passe/ }));

    await waitFor(() => expect(mocks.changePassword).toHaveBeenCalledWith('ancien123', 'nouveau123'));
    expect(await screen.findByText(/Mot de passe modifié avec succès/)).toBeTruthy();
  });

  it('refuse une confirmation différente', async () => {
    render(<DangoteAccountSettings />);
    fireEvent.change(screen.getAllByLabelText(/Mot de passe actuel/)[1], {
      target: { value: 'ancien123' },
    });
    fireEvent.change(screen.getByLabelText(/Nouveau mot de passe/), {
      target: { value: 'nouveau123' },
    });
    fireEvent.change(screen.getByLabelText(/Confirmer le mot de passe/), {
      target: { value: 'different123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Changer le mot de passe/ }));

    expect(await screen.findByText(/ne correspondent pas/)).toBeTruthy();
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
});
