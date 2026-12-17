import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';

const authState = vi.hoisted(() => ({
  caller: null as {
    userId: string;
    username: string;
    role: string;
    establishmentId: string | null;
    entiteId?: string | null;
  } | null,
}));

const adminClientMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('adminClient ne doit pas être appelé pour une création refusée.');
}));

vi.mock('../../api/_lib/supabaseAdmin', () => ({
  adminClient: adminClientMock,
  passwordAuthClient: vi.fn(),
}));

vi.mock('../../api/_lib/session', async () => {
  const actual = await vi.importActual<typeof import('../../api/_lib/session')>(
    '../../api/_lib/session',
  );
  return {
    ...actual,
    requireRole: async (_req: IncomingMessage, res: ServerResponse, allowed: string[]) => {
      if (!authState.caller) {
        actual.unauthorized(res);
        return null;
      }
      if (!allowed.includes(authState.caller.role)) {
        actual.forbidden(res);
        return null;
      }
      return authState.caller as never;
    },
  };
});

function fakeRes() {
  const state = { status: 0, body: '' };
  const res = {
    writeHead(status: number) {
      state.status = status;
    },
    end(chunk?: string) {
      state.body = chunk ?? '';
    },
  };
  return { res: res as unknown as ServerResponse, state };
}

function fakeReq(body: unknown): IncomingMessage {
  const req = {
    method: 'POST',
    url: '/api/auth/create-user',
    headers: {},
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(body));
    },
  } as unknown as IncomingMessage;
  (req as unknown as { body?: unknown }).body = JSON.stringify(body);
  return req;
}

beforeEach(() => {
  authState.caller = null;
  adminClientMock.mockClear();
});

describe('Création de compte — isolation ISM / Dangote', () => {
  it('la Direction ISM ne crée aucun compte Dangote', async () => {
    authState.caller = {
      userId: 'u-ism', username: 'admin', role: 'admin',
      establishmentId: null, entiteId: 'ent-ism',
    };
    const { default: handler } = await import('../../api/auth/create-user');
    const { res, state } = fakeRes();

    await handler(
      fakeReq({
        username: 'agent.dangote', password: 'secret123',
        role: 'rh', entiteId: 'ent-dangote',
      }),
      res,
    );

    expect(state.status).toBe(403);
    expect(state.body).toMatch(/ne crée pas de comptes Dangote/i);
    expect(adminClientMock).not.toHaveBeenCalled();
  });

  it('la Direction ISM ne crée pas de compte dans une autre entité', async () => {
    authState.caller = {
      userId: 'u-ism', username: 'admin', role: 'admin',
      establishmentId: null, entiteId: 'ent-ism',
    };
    const { default: handler } = await import('../../api/auth/create-user');
    const { res, state } = fakeRes();

    await handler(
      fakeReq({
        username: 'parent.autre', password: 'secret123',
        role: 'client', firstName: 'Awa', lastName: 'Diallo',
        entiteId: 'ent-dangote',
      }),
      res,
    );

    expect(state.status).toBe(403);
    expect(state.body).toMatch(/Entité non autorisée/i);
    expect(adminClientMock).not.toHaveBeenCalled();
  });

  it('la DCH Dangote ne crée pas d’agent hors de son entité', async () => {
    authState.caller = {
      userId: 'u-dangote', username: 'rh', role: 'rh',
      establishmentId: null, entiteId: 'ent-dangote',
    };
    const { default: handler } = await import('../../api/auth/create-user');
    const { res, state } = fakeRes();

    await handler(
      fakeReq({
        username: 'agent.autre', password: 'secret123',
        role: 'agent-dangote', entiteId: 'ent-ism',
      }),
      res,
    );

    expect(state.status).toBe(403);
    expect(state.body).toMatch(/Entité non autorisée/i);
    expect(adminClientMock).not.toHaveBeenCalled();
  });
});
