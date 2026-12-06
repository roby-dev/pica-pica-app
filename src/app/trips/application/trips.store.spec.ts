import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { CLOCK, ID_GENERATOR, IDB_DATABASE } from '@pp/shared/di';
import { Money, currency } from '@pp/shared/kernel';
import { openPicaPicaDb } from '@pp/shared/persistence';
import { FakeClock, SequentialIdGenerator } from '@pp/shared/testing';
import type { RateTable } from '../domain/rates';
import { FixedRateSource } from '../infrastructure/fixed.rate-source';
import { IdbTripRepository } from '../infrastructure/idb-trip.repository';
import { InMemoryTripRepository } from '../infrastructure/in-memory-trip.repository';
import { RATE_SOURCE } from './ports/rate-source';
import { TRIP_REPOSITORY } from './ports/trip.repository';
import { TripsStore } from './trips.store';

const PEN = currency('PEN');
const CLP = currency('CLP');
const USD = currency('USD');
const clock = () => new FakeClock(new Date('2026-12-06T10:00:00-05:00'));
const table: RateTable = { base: 'USD', rates: { USD: 1, PEN: 3.5, CLP: 1000 }, fetchedAt: '2026-12-06T14:00:00Z' };

let counter = 0;

function setup(options: { repository?: 'memory' | 'idb'; rates?: FixedRateSource; dbName?: string } = {}) {
  const rates = options.rates ?? new FixedRateSource(table);
  const dbName = options.dbName ?? `trips-test-${counter++}`;
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: CLOCK, useValue: clock() },
      { provide: ID_GENERATOR, useValue: new SequentialIdGenerator() },
      { provide: RATE_SOURCE, useValue: rates },
      { provide: IDB_DATABASE, useFactory: () => openPicaPicaDb(dbName) },
      {
        provide: TRIP_REPOSITORY,
        useClass: options.repository === 'idb' ? IdbTripRepository : InMemoryTripRepository,
      },
    ],
  });
  return { store: TestBed.inject(TripsStore), rates, dbName };
}

const tripInput = { name: 'Arica', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: 100000 };
const at = '2026-12-06T10:00:00-05:00';

describe('TripsStore', () => {
  it('creates one active trip and refuses a second', async () => {
    const { store } = setup();
    await store.load();
    expect((await store.createTrip(tripInput)).ok).toBe(true);
    expect(store.activeTrip()?.name).toBe('Arica');
    expect((await store.createTrip(tripInput)).ok).toBe(false);
  });

  it('records an exchange and a cash expense valued at the exchange rate', async () => {
    const { store } = setup();
    await store.load();
    await store.createTrip(tripInput);
    await store.recordExchange({ from: Money.of(140, PEN), to: Money.of(40000, CLP), note: null, occurredAt: at });
    await store.recordExpense({ what: 'Almuerzo', categoryKey: 'food', amount: Money.of(10000, CLP), payment: 'cash', occurredAt: at });

    const summary = store.activeSummary()!;
    expect(summary.spent).toEqual(Money.of(35, PEN));
    expect(summary.cashLeft).toEqual(Money.of(30000, CLP));
    expect(store.activeMovements()).toHaveLength(2);
  });

  it('confirms a card charge and revalues it', async () => {
    const { store } = setup();
    await store.load();
    const trip = await store.createTrip(tripInput);
    if (!trip.ok) throw trip.error;
    const added = await store.recordExpense({
      what: 'Zapatillas',
      categoryKey: 'shopping',
      amount: Money.of(14990, CLP),
      payment: 'card',
      occurredAt: at,
    });
    if (!added.ok) throw added.error;

    expect(store.activeSummary()!.card.pending).toEqual(Money.of(14.99, USD));
    await store.confirmCharge(trip.value.id, added.value.id, 1542);
    expect(store.activeSummary()!.card.confirmed).toEqual(Money.of(15.42, USD));
    expect(store.activeSummary()!.spent).toEqual(Money.of(53.97, PEN));
  });

  it('deletes a movement', async () => {
    const { store } = setup();
    await store.load();
    const trip = await store.createTrip(tripInput);
    if (!trip.ok) throw trip.error;
    const added = await store.recordExpense({ what: 'Taxi', categoryKey: 'transport', amount: Money.of(20, PEN), payment: 'cash', occurredAt: at });
    if (!added.ok) throw added.error;
    await store.deleteMovement(trip.value.id, added.value.id);
    expect(store.activeMovements()).toEqual([]);
  });

  it('completes the active trip so a new one can start', async () => {
    const { store } = setup();
    await store.load();
    await store.createTrip(tripInput);
    await store.completeActiveTrip();
    expect(store.activeTrip()).toBeNull();
    expect(store.pastTrips()).toHaveLength(1);
  });

  it('keeps the saved rates when the network fails', async () => {
    const rates = new FixedRateSource(table);
    const { store } = setup({ rates });
    rates.set(null);
    await store.refreshRates(true);
    expect(store.ratesStatus()).toBe('offline');
    expect(store.rates()).toEqual(table);
  });

  it('persists trips and movements in IndexedDB across restarts', async () => {
    const first = setup({ repository: 'idb' });
    await first.store.load();
    await first.store.createTrip(tripInput);
    await first.store.recordExpense({ what: 'Café', categoryKey: 'food', amount: Money.of(14990, CLP), payment: 'card', occurredAt: at });

    const second = setup({ repository: 'idb', dbName: first.dbName });
    await second.store.load();
    expect(second.store.activeTrip()?.budget).toEqual(Money.of(1000, PEN));
    const [movement] = second.store.activeMovements();
    expect(movement.kind === 'expense' && movement.card?.estimated).toEqual(Money.of(14.99, USD));
  });
});
