import { describe, it, expect } from 'vitest';
import { inferPaymentGroup, type InferredSubscription } from '../../api/_lib/settle';

function sub(
  id: string,
  childId: string,
  createdAt: string,
  status = 'pending',
): InferredSubscription {
  return {
    id,
    status,
    created_at: createdAt,
    child_id: childId,
    start_date: '2026-12-01T00:00:00.000Z',
    end_date: '2027-01-01T00:00:00.000Z',
    meals_remaining: 0,
  };
}

describe('Inférence des groupes de paiement', () => {
  it('ne fusionne pas deux paiements distincts faits à 38 secondes d’intervalle', () => {
    const inferred = inferPaymentGroup({
      payment: {
        subscription_id: 'S-NAHMA',
        child_id: 'C-NAHMA',
        created_at: '2026-12-01T10:29:40.477Z',
      },
      siblings: [
        sub('S-CHEIKH', 'C-CHEIKH', '2026-12-01T10:29:01.777Z'),
        sub('S-NAHMA', 'C-NAHMA', '2026-12-01T10:29:40.175Z'),
      ],
      linkedToOtherPayments: ['S-CHEIKH'],
    });

    expect(inferred).toBeNull();
  });

  it('fusionne un vrai panier de deux enfants non liés à un autre paiement', () => {
    const inferred = inferPaymentGroup({
      payment: {
        subscription_id: 'S-CHEIKH',
        child_id: 'C-CHEIKH',
        created_at: '2026-12-01T10:29:02.036Z',
      },
      siblings: [
        sub('S-CHEIKH', 'C-CHEIKH', '2026-12-01T10:29:01.777Z'),
        sub('S-NAHMA', 'C-NAHMA', '2026-12-01T10:29:40.175Z'),
      ],
      linkedToOtherPayments: [],
    });

    expect(inferred).toEqual({
      subscriptionIds: ['S-CHEIKH', 'S-NAHMA'],
      childIds: ['C-CHEIKH', 'C-NAHMA'],
    });
  });

  it('ne compte qu’un abonnement par enfant dans le groupe', () => {
    const inferred = inferPaymentGroup({
      payment: {
        subscription_id: 'S-CHEIKH-2',
        child_id: 'C-CHEIKH',
        created_at: '2026-12-01T10:00:00.000Z',
      },
      siblings: [
        sub('S-CHEIKH-1', 'C-CHEIKH', '2026-12-01T09:59:50.000Z'),
        sub('S-CHEIKH-2', 'C-CHEIKH', '2026-12-01T10:00:00.000Z'),
        sub('S-NAHMA', 'C-NAHMA', '2026-12-01T10:00:10.000Z'),
      ],
      linkedToOtherPayments: [],
    });

    expect(inferred).toEqual({
      subscriptionIds: ['S-CHEIKH-2', 'S-NAHMA'],
      childIds: ['C-CHEIKH', 'C-NAHMA'],
    });
  });
});
