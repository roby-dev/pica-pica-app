import { TestBed } from '@angular/core/testing';
import { CATALOG_REPOSITORY, CatalogStore, EXPENSE_REPOSITORY, ExpensesStore, SEED_CATEGORIES } from '@pp/expenses';
import { provideSettings, SettingsStore } from '@pp/settings';
import { CLOCK, ID_GENERATOR } from '@pp/shared/di';
import { Money } from '@pp/shared/kernel';
import { FakeClock } from '@pp/shared/testing';
import { provideTrips, TripsStore } from '@pp/trips';
import { InMemoryCatalogRepository } from '../../expenses/infrastructure/memory/in-memory-catalog.repository';
import { InMemoryExpenseRepository } from '../../expenses/infrastructure/memory/in-memory-expense.repository';
import { seedCatalog } from '../../expenses/application/use-cases/seed-catalog';
import { BackupService } from './backup.service';

const NOW = new Date('2026-10-30T13:00:00-05:00');

async function device(idPrefix = 'id') {
  TestBed.resetTestingModule();
  const catalogRepository = new InMemoryCatalogRepository();
  let seq = 0;
  TestBed.configureTestingModule({
    providers: [
      provideSettings({ persistence: 'memory' }),
      provideTrips({ persistence: 'memory' }),
      { provide: EXPENSE_REPOSITORY, useValue: new InMemoryExpenseRepository() },
      { provide: CATALOG_REPOSITORY, useValue: catalogRepository },
      { provide: CLOCK, useValue: new FakeClock(NOW) },
      { provide: ID_GENERATOR, useValue: { next: () => `${idPrefix}-${++seq}` } },
    ],
  });
  return { catalogRepository };
}

async function ready() {
  const expenses = TestBed.inject(ExpensesStore);
  const catalog = TestBed.inject(CatalogStore);
  const settings = TestBed.inject(SettingsStore);
  const trips = TestBed.inject(TripsStore);
  await vi.waitFor(() => expect(catalog.ready() && settings.ready() && !expenses.isLoading()).toBe(true));
  return { expenses, catalog, settings, trips, backup: TestBed.inject(BackupService) };
}

describe('BackupService', () => {
  it('restores a backup (including active and completed trips) on an empty device, and a second restore adds nothing', async () => {
    const source = await device();
    await seedCatalog(source.catalogRepository, NOW);
    const a = await ready();
    await a.expenses.add({ what: 'Café', amountMinor: 900, categoryId: SEED_CATEGORIES[0].id, paymentMethodId: 'pm-efectivo', occurredAt: '2026-10-30T08:00:00-05:00', place: 'Starbucks' });
    await a.catalog.renameCategory(SEED_CATEGORIES[1].id, 'Golosinas');
    await a.settings.update({ theme: 'light' });

    // Create a completed trip with an exchange and an expense, plus an active trip with a movement.
    const firstTrip = await a.trips.createTrip({ name: 'Arica', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: 50000 });
    expect(firstTrip.ok).toBe(true);
    await a.trips.recordExchange({
      from: Money.fromMinor(10000, 'PEN' as never),
      to: Money.fromMinor(25000, 'CLP' as never),
      note: 'Cambio 1',
      occurredAt: '2026-10-30T09:00:00-05:00',
    });
    await a.trips.recordExpense({
      what: 'Almuerzo',
      categoryKey: 'food',
      amount: Money.fromMinor(10000, 'CLP' as never),
      payment: 'cash',
      occurredAt: '2026-10-30T10:00:00-05:00',
    });
    await a.trips.completeActiveTrip();

    const secondTrip = await a.trips.createTrip({ name: 'Santiago', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: null });
    expect(secondTrip.ok).toBe(true);
    await a.trips.recordExchange({
      from: Money.fromMinor(20000, 'PEN' as never),
      to: Money.fromMinor(50000, 'CLP' as never),
      note: null,
      occurredAt: '2026-10-30T11:00:00-05:00',
    });

    const text = JSON.stringify(await a.backup.createBackup());

    await device();
    const b = await ready();
    const first = await b.backup.restore(text);
    expect(first.ok && first.value).toMatchObject({
      imported: 1,
      duplicates: 0,
      invalid: 0,
      categories: SEED_CATEGORIES.length,
      methods: 5,
      trips: 2,
      tripMovements: 3,
    });
    expect(b.expenses.all()[0]).toMatchObject({ what: 'Café', place: 'Starbucks' });
    expect(b.catalog.categoryById().get(SEED_CATEGORIES[1].id)?.name).toBe('Golosinas');
    expect(b.settings.theme()).toBe('light');
    expect(b.trips.trips().length).toBe(2);
    expect(b.trips.activeTrip()?.name).toBe('Santiago');
    expect(b.trips.activeMovements().length).toBe(1);
    const completed = b.trips.pastTrips()[0];
    expect(completed?.name).toBe('Arica');
    await b.trips.loadMovements(completed.id);
    expect(b.trips.movementsFor(completed.id).length).toBe(2);

    const second = await b.backup.restore(text);
    expect(second.ok && second.value).toMatchObject({
      imported: 0,
      duplicates: 1,
      categories: 0,
      methods: 0,
      trips: 0,
      tripMovements: 0,
    });
    expect(b.expenses.all().length).toBe(1);
    expect(b.trips.trips().length).toBe(2);
  });

  it('restores a legacy v1 backup without trips and keeps existing trips untouched', async () => {
    const source = await device();
    await seedCatalog(source.catalogRepository, NOW);
    const target = await ready();
    await target.trips.createTrip({ name: 'Viaje actual', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: 30000 });

    const legacyV1 = JSON.stringify({
      format: 'pica-pica-backup',
      version: 1,
      exportedAt: '2026-10-30T12:00:00-05:00',
      settings: { theme: 'dark', defaultCurrency: 'PEN', antThresholdMinor: 2000 },
      categories: [{ id: SEED_CATEGORIES[0].id, name: SEED_CATEGORIES[0].name, emoji: SEED_CATEGORIES[0].emoji, color: SEED_CATEGORIES[0].color, archived: false, position: 0 }],
      methods: [{ id: 'pm-efectivo', name: 'Efectivo', kind: 'cash', archived: false, position: 0 }],
      expenses: [{
        id: 'legacy-e1', what: 'Pan', amount: { amountMinor: 300, currency: 'PEN' }, categoryId: SEED_CATEGORIES[0].id,
        paymentMethodId: 'pm-efectivo', place: null, occurredAt: '2026-10-30T08:00:00-05:00', note: null,
        createdAt: '2026-10-30T08:00:00-05:00', updatedAt: '2026-10-30T08:00:00-05:00', deletedAt: null,
      }],
    });

    const result = await target.backup.restore(legacyV1);
    expect(result.ok && result.value).toMatchObject({ imported: 1, trips: 0, tripMovements: 0 });
    expect(target.trips.activeTrip()?.name).toBe('Viaje actual');
  });

  it('keeps the existing active trip active when restoring a backup that also contains another active trip', async () => {
    const source = await device('a');
    await seedCatalog(source.catalogRepository, NOW);
    const a = await ready();
    await a.trips.createTrip({ name: 'Viaje del respaldo', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: null });
    const text = JSON.stringify(await a.backup.createBackup());

    await device('b');
    const b = await ready();
    const localTrip = await b.trips.createTrip({ name: 'Viaje local', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: null });
    expect(localTrip.ok).toBe(true);

    const res = await b.backup.restore(text);
    expect(res.ok && res.value).toMatchObject({ trips: 1, tripMovements: 0 });
    expect(b.trips.trips().length).toBe(2);
    const activeTrips = b.trips.trips().filter((t) => t.status === 'active');
    expect(activeTrips.length).toBe(1);
    expect(activeTrips[0].name).toBe('Viaje local');
    expect(b.trips.pastTrips().map((t) => t.name)).toEqual(['Viaje del respaldo']);
  });

  it('does not overwrite an existing movement when a backup reuses its ID under another trip, and ignores orphan movements', async () => {
    const source = await device('a');
    await seedCatalog(source.catalogRepository, NOW);
    const a = await ready();
    const tripA = await a.trips.createTrip({ name: 'Viaje A', baseCurrency: 'PEN', destinationCurrency: 'CLP', cardCurrency: 'USD', budgetMinor: null });
    expect(tripA.ok).toBe(true);
    const movA = await a.trips.recordExchange({
      from: Money.fromMinor(10000, 'PEN' as never),
      to: Money.fromMinor(25000, 'CLP' as never),
      note: 'Original',
      occurredAt: '2026-10-30T09:00:00-05:00',
    });
    expect(movA.ok).toBe(true);
    const existingMovId = movA.ok ? movA.value.id : '';

    // Build a backup with a different trip whose movement collides with existingMovId, plus an orphan movement.
    const backup = await a.backup.createBackup();
    const collidingBackup = JSON.stringify({
      ...backup,
      trips: [
        {
          id: 'other-trip',
          name: 'Otro viaje',
          baseCurrency: 'PEN',
          destinationCurrency: 'CLP',
          cardCurrency: 'USD',
          budget: null,
          status: 'completed',
          createdAt: '2026-10-29T08:00:00Z',
          endedAt: '2026-10-29T20:00:00Z',
        },
      ],
      tripMovements: [
        {
          kind: 'exchange',
          id: existingMovId,
          tripId: 'other-trip',
          from: { amountMinor: 99999, currency: 'PEN' },
          to: { amountMinor: 99999, currency: 'CLP' },
          note: 'Sobrescrito',
          occurredAt: '2026-10-29T10:00:00Z',
          createdAt: '2026-10-29T10:00:00Z',
        },
        {
          kind: 'exchange',
          id: 'orphan-mov',
          tripId: 'non-existent-trip',
          from: { amountMinor: 5000, currency: 'PEN' },
          to: { amountMinor: 12000, currency: 'CLP' },
          note: null,
          occurredAt: '2026-10-29T11:00:00Z',
          createdAt: '2026-10-29T11:00:00Z',
        },
      ],
    });

    const res = await a.backup.restore(collidingBackup);
    expect(res.ok && res.value).toMatchObject({ trips: 1, tripMovements: 0 });
    // Original movement in Viaje A must still exist untouched.
    const exported = await a.trips.exportAll();
    const original = exported.movements.find((m) => m.id === existingMovId);
    expect(original?.tripId).toBe(tripA.ok ? tripA.value.id : '');
    expect(original?.kind === 'exchange' && original.note).toBe('Original');
    expect(exported.movements.find((m) => m.id === 'orphan-mov')).toBeUndefined();
  });

  it('refuses a file that is not a backup and changes nothing', async () => {
    await device();
    const { backup, expenses, trips } = await ready();
    expect((await backup.restore('{"x":1}')).ok).toBe(false);
    expect(expenses.all()).toEqual([]);
    expect(trips.trips()).toEqual([]);
  });
});
