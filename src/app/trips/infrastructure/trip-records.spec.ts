import { Money, currency } from '@pp/shared/kernel';
import type { TripExpense } from '../domain/trip';
import { movementFromRecord, movementToRecord } from './trip-records';

const expense: TripExpense = {
  kind: 'expense',
  id: 'e1',
  tripId: 't1',
  what: 'Zapatillas',
  categoryKey: 'shopping',
  amount: Money.of(14990, currency('CLP')),
  payment: 'card',
  base: Money.of(53.97, currency('PEN')),
  baseRate: 0.0035,
  rateSource: 'market',
  card: { estimated: Money.of(14.99, currency('USD')), confirmed: Money.of(15.42, currency('USD')), baseRatePerCard: 3.5 },
  occurredAt: '2026-12-06T10:00:00-05:00',
  createdAt: '2026-12-06T15:00:00.000Z',
};

describe('trip records', () => {
  it('round-trips a confirmed card expense', () => {
    expect(movementFromRecord(movementToRecord(expense))).toEqual(expense);
  });

  it('rejects an expense record without a valid rate', () => {
    const record = movementToRecord(expense);
    delete record['baseRate'];
    expect(movementFromRecord(record)).toBeNull();
  });
});
