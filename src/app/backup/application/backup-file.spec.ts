import { describe, expect, it } from 'vitest';
import { BACKUP_VERSION, BackupFormatError, buildBackup, parseBackup } from './backup-file';

const expense = {
  id: 'e1', what: 'Café', amount: { amountMinor: 900, currency: 'PEN' }, categoryId: 'cat-cafe',
  paymentMethodId: 'pm-efectivo', place: null, occurredAt: '2026-10-30T08:00:00-05:00', note: null,
  createdAt: 'x', updatedAt: 'x', deletedAt: null,
};
const trip = {
  id: 't1', name: 'Arica', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD',
  budget: { amountMinor: 50000, currency: 'PEN' }, status: 'active',
  createdAt: '2026-12-06T08:00:00Z', endedAt: null,
};
const tripExchange = {
  kind: 'exchange', id: 'm1', tripId: 't1',
  from: { amountMinor: 10000, currency: 'PEN' }, to: { amountMinor: 25000, currency: 'CLP' },
  note: 'Casa de cambio', occurredAt: '2026-12-06T09:00:00Z', createdAt: '2026-12-06T09:00:00Z',
};
const tripExpense = {
  kind: 'expense', id: 'm2', tripId: 't1', what: 'Almuerzo', categoryKey: 'food',
  amount: { amountMinor: 10000, currency: 'CLP' }, payment: 'card',
  base: { amountMinor: 4000, currency: 'PEN' }, baseRate: 0.004, rateSource: 'market',
  card: {
    estimated: { amountMinor: 1050, currency: 'USD' },
    confirmed: { amountMinor: 1080, currency: 'USD' },
    baseRatePerCard: 3.8,
  },
  occurredAt: '2026-12-06T13:00:00Z', createdAt: '2026-12-06T13:00:00Z',
};
const valid = {
  exportedAt: '2026-10-30T12:00:00-05:00',
  settings: { theme: 'dark' as const, defaultCurrency: 'PEN', antThresholdMinor: 2000 },
  categories: [{ id: 'cat-cafe', name: 'Café', emoji: '☕', color: 'red', archived: false, position: 0 }],
  methods: [{ id: 'pm-efectivo', name: 'Efectivo', kind: 'cash', archived: false, position: 0 }],
  expenses: [expense],
  trips: [trip],
  tripMovements: [tripExchange, tripExpense],
};

describe('backup file', () => {
  it('round-trips through JSON with trips and movements', () => {
    const file = buildBackup(valid as never);
    const parsed = parseBackup(JSON.stringify(file));
    expect(parsed.ok && parsed.value).toEqual(file);
  });

  it('accepts a legacy v1 backup without trips or tripMovements', () => {
    const legacy = {
      format: 'pica-pica-backup',
      version: 1,
      exportedAt: valid.exportedAt,
      settings: valid.settings,
      categories: valid.categories,
      methods: valid.methods,
      expenses: valid.expenses,
    };
    const parsed = parseBackup(JSON.stringify(legacy));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.trips).toEqual([]);
      expect(parsed.value.tripMovements).toEqual([]);
      expect(parsed.value.expenses).toEqual(valid.expenses);
    }
  });

  it.each([
    ['not json', 'nope'],
    ['another format', JSON.stringify({ format: 'x' })],
    ['a smart spend list', JSON.stringify([{ titulo: 'x', detalles: [] }])],
    ['a newer version', JSON.stringify({ ...buildBackup(valid as never), version: BACKUP_VERSION + 1 })],
    ['an unknown version 0', JSON.stringify({ ...buildBackup(valid as never), version: 0 })],
    ['a bad currency', JSON.stringify(buildBackup({ ...valid, expenses: [{ ...expense, amount: { amountMinor: 1, currency: 'ZZZ9' } }] } as never))],
    ['a non-positive threshold', JSON.stringify(buildBackup({ ...valid, settings: { ...valid.settings, antThresholdMinor: 0 } } as never))],
    ['a malformed expense', JSON.stringify(buildBackup({ ...valid, expenses: [{ id: 'e1' }] } as never))],
    ['a malformed trip', JSON.stringify(buildBackup({ ...valid, trips: [{ id: 't1', status: 'bogus' }] } as never))],
    ['a trip with invalid currency', JSON.stringify(buildBackup({ ...valid, trips: [{ ...trip, baseCurrency: '999' }] } as never))],
    ['a malformed trip movement', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ id: 'm1', kind: 'unknown' }] } as never))],
    ['a trip expense with invalid category', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, categoryKey: 'nope' }] } as never))],
    ['a trip expense with non-positive rate', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, baseRate: 0 }] } as never))],
    ['a trip expense with invalid card charge', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, card: { estimated: { amountMinor: 100, currency: 'USD' }, confirmed: null, baseRatePerCard: -1 } }] } as never))],
    ['v2 missing trips array', JSON.stringify({ ...buildBackup(valid as never), trips: undefined })],
    ['v1 with malformed trips field', JSON.stringify({ format: 'pica-pica-backup', version: 1, exportedAt: valid.exportedAt, settings: valid.settings, categories: valid.categories, methods: valid.methods, expenses: valid.expenses, trips: 'bad' })],
    ['a trip with non-positive budget', JSON.stringify(buildBackup({ ...valid, trips: [{ ...trip, budget: { amountMinor: 0, currency: 'PEN' } }] } as never))],
    ['a trip with lowercase currency', JSON.stringify(buildBackup({ ...valid, trips: [{ ...trip, baseCurrency: 'pen' }] } as never))],
    ['a completed trip without endedAt', JSON.stringify(buildBackup({ ...valid, trips: [{ ...trip, status: 'completed', endedAt: null }] } as never))],
    ['an active trip with endedAt', JSON.stringify(buildBackup({ ...valid, trips: [{ ...trip, status: 'active', endedAt: '2026-12-07T00:00:00Z' }] } as never))],
    ['an exchange with non-positive amount', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExchange, from: { amountMinor: 0, currency: 'PEN' } }] } as never))],
    ['an exchange with identical currencies', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExchange, to: { amountMinor: 10000, currency: 'PEN' } }] } as never))],
    ['a trip expense with non-positive amount', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, amount: { amountMinor: 0, currency: 'CLP' } }] } as never))],
    ['a trip expense with negative base', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, base: { amountMinor: -1, currency: 'PEN' } }] } as never))],
    ['a cash trip expense with a card charge', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, payment: 'cash' }] } as never))],
    ['a card charge with non-positive confirmed amount', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, card: { ...tripExpense.card, confirmed: { amountMinor: 0, currency: 'USD' } } }] } as never))],
    ['a card charge with mismatched confirmed currency', JSON.stringify(buildBackup({ ...valid, tripMovements: [{ ...tripExpense, card: { ...tripExpense.card, confirmed: { amountMinor: 1000, currency: 'PEN' } } }] } as never))],
  ])('rejects %s', (_name, text) => {
    const parsed = parseBackup(text);
    expect(!parsed.ok && parsed.error).toBeInstanceOf(BackupFormatError);
  });
});
