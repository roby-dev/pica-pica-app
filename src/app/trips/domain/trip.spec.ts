import { Money, currency } from '@pp/shared/kernel';
import { rateBetween, type RateTable } from './rates';
import {
  cashBalance,
  cashRate,
  confirmCardCharge,
  createTrip,
  recordExchange,
  recordExpense,
  summarizeTrip,
  type Trip,
  type TripExpense,
  type TripMovement,
} from './trip';

const PEN = currency('PEN');
const CLP = currency('CLP');
const USD = currency('USD');
const now = new Date('2026-12-06T15:00:00Z');

const table: RateTable = {
  base: 'USD',
  rates: { USD: 1, PEN: 3.5, CLP: 1000 },
  fetchedAt: '2026-12-06T14:00:00Z',
};
const market = (from: string, to: string) => rateBetween(table, from, to);
const noMarket = () => null;

const trip = (): Trip => {
  const result = createTrip(
    { name: 'Arica Dic 2026', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: 100000 },
    { id: 't1', now },
  );
  if (!result.ok) throw result.error;
  return result.value;
};

const exchange = (penMajor: number, clpMajor: number, id = 'x1'): TripMovement => {
  const result = recordExchange(
    trip(),
    { from: Money.of(penMajor, PEN), to: Money.of(clpMajor, CLP), note: null, occurredAt: now.toISOString() },
    { id, now },
  );
  if (!result.ok) throw result.error;
  return result.value;
};

const expense = (
  movements: readonly TripMovement[],
  amount: Money,
  payment: 'cash' | 'card',
  rates = market,
  id = 'e1',
): TripExpense => {
  const result = recordExpense(
    trip(),
    movements,
    { what: 'Empanadas', categoryKey: 'food', amount, payment, occurredAt: now.toISOString() },
    rates,
    { id, now },
  );
  if (!result.ok) throw result.error;
  return result.value;
};

describe('trip', () => {
  it('creates an active trip with its currencies and budget in the base currency', () => {
    const t = trip();
    expect(t.status).toBe('active');
    expect(t.budget).toEqual(Money.of(1000, PEN));
    expect([t.baseCurrency, t.destinationCurrency, t.cardCurrency]).toEqual(['PEN', 'CLP', 'USD']);
  });

  it('rejects a trip without a name', () => {
    const result = createTrip(
      { name: '  ', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: null },
      { id: 't1', now },
    );
    expect(result.ok).toBe(false);
  });

  it('rejects an exchange between the same currency', () => {
    const result = recordExchange(
      trip(),
      { from: Money.of(10, PEN), to: Money.of(10, PEN), note: null, occurredAt: now.toISOString() },
      { id: 'x', now },
    );
    expect(result.ok).toBe(false);
  });

  it('values cash at the weighted average rate obtained when exchanging', () => {
    const movements = [exchange(140, 40000, 'x1'), exchange(60, 20000, 'x2')];
    expect(cashRate(movements, CLP, PEN)).toBeCloseTo(200 / 60000, 10);

    const spent = expense(movements, Money.of(14990, CLP), 'cash');
    expect(spent.rateSource).toBe('cash');
    expect(spent.base).toEqual(Money.of(49.97, PEN));
    expect(spent.card).toBeNull();
  });

  it('falls back to the market rate for cash when nothing was exchanged', () => {
    const spent = expense([], Money.of(10000, CLP), 'cash');
    expect(spent.rateSource).toBe('market');
    expect(spent.base).toEqual(Money.of(35, PEN));
  });

  it('estimates the card charge at the market rate and keeps it pending', () => {
    const spent = expense([], Money.of(14990, CLP), 'card');
    expect(spent.card?.estimated).toEqual(Money.of(14.99, USD));
    expect(spent.card?.confirmed).toBeNull();
    expect(spent.base).toEqual(Money.of(52.47, PEN));
  });

  it('recomputes the base amount when the charged dollars are confirmed', () => {
    const spent = expense([], Money.of(14990, CLP), 'card');
    const confirmed = confirmCardCharge(spent, Money.of(15.42, USD));
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.value.card?.confirmed).toEqual(Money.of(15.42, USD));
    expect(confirmed.value.base).toEqual(Money.of(53.97, PEN));
  });

  it('keeps an expense in the base currency as is', () => {
    const spent = expense([], Money.of(25, PEN), 'card');
    expect(spent.base).toEqual(Money.of(25, PEN));
    expect(spent.rateSource).toBe('same');
    expect(spent.card).toBeNull();
  });

  it('refuses a foreign expense when no rate is available', () => {
    const result = recordExpense(
      trip(),
      [],
      { what: 'x', categoryKey: 'food', amount: Money.of(1000, CLP), payment: 'card', occurredAt: now.toISOString() },
      noMarket,
      { id: 'e', now },
    );
    expect(result.ok).toBe(false);
  });

  it('accepts a manual rate when the market rate is unavailable', () => {
    const result = recordExpense(
      trip(),
      [],
      {
        what: 'x',
        categoryKey: 'food',
        amount: Money.of(1000, CLP),
        payment: 'cash',
        occurredAt: now.toISOString(),
        manualBaseRate: 0.0035,
      },
      noMarket,
      { id: 'e', now },
    );
    expect(result.ok && result.value.base).toEqual(Money.of(3.5, PEN));
  });

  it('tracks destination cash: exchanges in, cash expenses out, card expenses ignored', () => {
    const movements: TripMovement[] = [exchange(140, 40000)];
    movements.push(expense(movements, Money.of(10000, CLP), 'cash', market, 'e1'));
    movements.push(expense(movements, Money.of(5000, CLP), 'card', market, 'e2'));
    expect(cashBalance(movements, CLP)).toEqual(Money.of(30000, CLP));
  });

  it('summarizes spending without counting exchanges', () => {
    const movements: TripMovement[] = [exchange(140, 40000)];
    movements.push(expense(movements, Money.of(10000, CLP), 'cash', market, 'e1'));
    movements.push(expense(movements, Money.of(14990, CLP), 'card', market, 'e2'));

    const summary = summarizeTrip(trip(), movements);
    expect(summary.spent).toEqual(Money.of(35 + 52.47, PEN));
    expect(summary.byPayment.cash).toEqual(Money.of(35, PEN));
    expect(summary.byPayment.card).toEqual(Money.of(52.47, PEN));
    expect(summary.byCategory).toEqual([{ key: 'food', total: Money.of(87.47, PEN), count: 2 }]);
    expect(summary.cashLeft).toEqual(Money.of(30000, CLP));
    expect(summary.card.pending).toEqual(Money.of(14.99, USD));
    expect(summary.card.confirmed).toEqual(Money.zero(USD));
    expect(summary.remaining).toEqual(Money.of(1000 - 35, PEN));
  });

  it('leaves the cash budget untouched by card expenses', () => {
    const summary = summarizeTrip(trip(), [expense([], Money.of(14990, CLP), 'card')]);
    expect(summary.spent).toEqual(Money.of(52.47, PEN));
    expect(summary.byPayment.card).toEqual(Money.of(52.47, PEN));
    expect(summary.remaining).toEqual(Money.of(1000, PEN));
  });

  it('compares confirmed card charges against their estimate', () => {
    const spent = expense([], Money.of(14990, CLP), 'card');
    const confirmed = confirmCardCharge(spent, Money.of(15.42, USD));
    if (!confirmed.ok) throw confirmed.error;

    const summary = summarizeTrip(trip(), [confirmed.value]);
    expect(summary.card.confirmed).toEqual(Money.of(15.42, USD));
    expect(summary.card.confirmedEstimate).toEqual(Money.of(14.99, USD));
    expect(summary.card.pending).toEqual(Money.zero(USD));
  });

  it('tracks cash exchanged in, returned to base, and FX spread difference', () => {
    // Buy 87,000 CLP with 300 PEN (rate = 300/87000 ≈ 0.0034482759 PEN/CLP)
    const buy = exchange(300, 87000, 'x1');
    const movements: TripMovement[] = [buy];
    movements.push(expense(movements, Money.of(78030, CLP), 'cash', market, 'e1'));
    // Return leftover 8,970 CLP (cost ~30.93 PEN) for 28.00 PEN -> -2.93 PEN spread
    const ret = recordExchange(
      trip(),
      { from: Money.of(8970, CLP), to: Money.of(28, PEN), note: 'Vuelta', occurredAt: now.toISOString() },
      { id: 'x2', now },
    );
    if (!ret.ok) throw ret.error;
    movements.push(ret.value);

    const summary = summarizeTrip(trip(), movements);
    expect(summary.cashLeft).toEqual(Money.zero(CLP));
    expect(summary.cashFlow.exchangedIn).toEqual(Money.of(300, PEN));
    expect(summary.cashFlow.exchangedOut).toEqual(Money.of(28, PEN));
    expect(summary.cashFlow.returnedDestination).toEqual(Money.of(8970, CLP));
    expect(summary.cashFlow.exchangeDiff).toEqual(Money.of(-2.93, PEN));
  });

  it('reports null exchangeDiff when no destination cash was returned', () => {
    const summary = summarizeTrip(trip(), [exchange(300, 87000)]);
    expect(summary.cashFlow.exchangedIn).toEqual(Money.of(300, PEN));
    expect(summary.cashFlow.exchangedOut).toEqual(Money.zero(PEN));
    expect(summary.cashFlow.returnedDestination).toEqual(Money.zero(CLP));
    expect(summary.cashFlow.exchangeDiff).toBeNull();
  });

  it('keeps totals frozen when market rates change later', () => {
    const spent = expense([], Money.of(10000, CLP), 'card');
    const later = summarizeTrip(trip(), [spent]);
    expect(later.spent).toEqual(Money.of(35, PEN));
  });
});

describe('rounding', () => {
  it('rounds a CLP cash expense at PEN cents and keeps payment totals equal to spent', () => {
    const movements: TripMovement[] = [exchange(100, 25000)];
    const cash = expense(movements, Money.of(1234, CLP), 'cash', market, 'e1');
    expect(cash.base.amountMinor).toBe(494);
    const card = expense(movements, Money.of(777, CLP), 'card', market, 'e2');
    const summary = summarizeTrip(trip(), [...movements, cash, card]);
    expect(summary.byPayment.cash.amountMinor + summary.byPayment.card.amountMinor).toBe(summary.spent.amountMinor);
  });
});

describe('rateBetween', () => {
  it('crosses rates through the table base', () => {
    expect(rateBetween(table, 'CLP', 'PEN')).toBeCloseTo(0.0035, 10);
    expect(rateBetween(table, 'PEN', 'CLP')).toBeCloseTo(1000 / 3.5, 10);
  });

  it('returns null for an unknown currency', () => {
    expect(rateBetween(table, 'CLP', 'XXX')).toBeNull();
  });
});
