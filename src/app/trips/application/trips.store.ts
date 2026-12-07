import { Injectable, computed, inject, signal } from '@angular/core';
import { CLOCK, ID_GENERATOR } from '@pp/shared/di';
import { Money, err, ok, type DomainError, type Result } from '@pp/shared/kernel';
import { lookupIn, type RateTable } from '../domain/rates';
import {
  TripValidationError,
  completeTrip,
  confirmCardCharge,
  createTrip,
  recordExchange,
  recordExpense,
  reopenTrip,
  summarizeTrip,
  type ExchangeInput,
  type ExpenseInput,
  type Trip,
  type TripInput,
  type TripMovement,
} from '../domain/trip';
import { RATE_SOURCE } from './ports/rate-source';
import { TRIP_REPOSITORY } from './ports/trip.repository';

/** A saved table younger than this is used without asking the network. */
export const RATES_TTL_MS = 2 * 60 * 60 * 1000;

export type RatesStatus = 'idle' | 'loading' | 'offline';

export interface TripBackupData {
  readonly trips: readonly Trip[];
  readonly movements: readonly TripMovement[];
}

export interface TripImportSummary {
  readonly trips: number;
  readonly movements: number;
  readonly duplicateTrips: number;
  readonly duplicateMovements: number;
}

const byNewest = (a: TripMovement, b: TripMovement) =>
  b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt);

@Injectable({ providedIn: 'root' })
export class TripsStore {
  private readonly repository = inject(TRIP_REPOSITORY);
  private readonly rateSource = inject(RATE_SOURCE);
  private readonly clock = inject(CLOCK);
  private readonly ids = inject(ID_GENERATOR);

  private readonly tripList = signal<readonly Trip[]>([]);
  private readonly movementsByTrip = signal<Readonly<Record<string, readonly TripMovement[]>>>({});
  private loading: Promise<void> | null = null;

  readonly loaded = signal(false);
  readonly rates = signal<RateTable | null>(this.rateSource.cached());
  readonly ratesStatus = signal<RatesStatus>('idle');
  readonly market = computed(() => lookupIn(this.rates()));

  readonly trips = computed(() => [...this.tripList()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  readonly activeTrip = computed(() => this.tripList().find((t) => t.status === 'active') ?? null);
  readonly pastTrips = computed(() => this.trips().filter((t) => t.status === 'completed'));
  readonly activeMovements = computed(() => {
    const trip = this.activeTrip();
    return trip ? this.movementsFor(trip.id) : [];
  });
  readonly activeSummary = computed(() => {
    const trip = this.activeTrip();
    return trip ? summarizeTrip(trip, this.activeMovements()) : null;
  });

  /** Loads every trip and the movements of the active one. Safe to call repeatedly. */
  load(): Promise<void> {
    this.loading ??= (async () => {
      const trips = await this.repository.listTrips();
      this.tripList.set(trips);
      const active = trips.find((t) => t.status === 'active');
      if (active) await this.loadMovements(active.id);
      this.loaded.set(true);
    })();
    return this.loading;
  }

  now(): Date {
    return this.clock.now();
  }

  tripById(id: string): Trip | null {
    return this.tripList().find((t) => t.id === id) ?? null;
  }

  movementsFor(tripId: string): readonly TripMovement[] {
    return this.movementsByTrip()[tripId] ?? [];
  }

  async loadMovements(tripId: string): Promise<void> {
    const movements = await this.repository.listMovements(tripId);
    this.movementsByTrip.update((all) => ({ ...all, [tripId]: [...movements].sort(byNewest) }));
  }

  /** Uses the saved table while fresh; otherwise asks the network and keeps the old one if that fails. */
  async refreshRates(force = false): Promise<void> {
    const current = this.rates();
    const age = current ? this.clock.now().getTime() - Date.parse(current.fetchedAt) : Infinity;
    if (!force && age < RATES_TTL_MS) return;
    this.ratesStatus.set('loading');
    const latest = await this.rateSource.fetchLatest();
    if (latest) {
      this.rates.set(latest);
      this.ratesStatus.set('idle');
    } else {
      this.ratesStatus.set('offline');
    }
  }

  async createTrip(input: TripInput): Promise<Result<Trip, DomainError>> {
    if (this.activeTrip()) return err(new TripValidationError('Ya tienes un viaje activo. Termínalo primero.'));
    const created = createTrip(input, this.context());
    if (!created.ok) return created;
    await this.repository.saveTrip(created.value);
    this.tripList.update((trips) => [...trips, created.value]);
    this.movementsByTrip.update((all) => ({ ...all, [created.value.id]: [] }));
    return created;
  }

  async completeActiveTrip(): Promise<Trip | null> {
    const trip = this.activeTrip();
    if (!trip) return null;
    const completed = completeTrip(trip, this.clock.now());
    await this.saveTrip(completed);
    return completed;
  }

  async reopen(tripId: string): Promise<Result<Trip, DomainError>> {
    const trip = this.tripById(tripId);
    if (!trip) return err(new TripValidationError('Viaje no encontrado.'));
    if (this.activeTrip()) return err(new TripValidationError('Ya tienes un viaje activo.'));
    const reopened = reopenTrip(trip);
    await this.saveTrip(reopened);
    await this.loadMovements(tripId);
    return ok(reopened);
  }

  async recordExpense(input: ExpenseInput): Promise<Result<TripMovement, DomainError>> {
    const trip = this.activeTrip();
    if (!trip) return err(new TripValidationError('No hay un viaje activo.'));
    const recorded = recordExpense(trip, this.movementsFor(trip.id), input, this.market(), this.context());
    if (!recorded.ok) return recorded;
    await this.addMovement(recorded.value);
    return recorded;
  }

  async recordExchange(input: ExchangeInput): Promise<Result<TripMovement, DomainError>> {
    const trip = this.activeTrip();
    if (!trip) return err(new TripValidationError('No hay un viaje activo.'));
    const recorded = recordExchange(trip, input, this.context());
    if (!recorded.ok) return recorded;
    await this.addMovement(recorded.value);
    return recorded;
  }

  async confirmCharge(tripId: string, movementId: string, chargedMinor: number): Promise<Result<TripMovement, DomainError>> {
    const movement = this.movementsFor(tripId).find((m) => m.id === movementId);
    if (!movement || movement.kind !== 'expense' || !movement.card) {
      return err(new TripValidationError('Gasto con tarjeta no encontrado.'));
    }
    const confirmed = confirmCardCharge(movement, Money.fromMinor(chargedMinor, movement.card.estimated.currency));
    if (!confirmed.ok) return confirmed;
    await this.repository.saveMovement(confirmed.value);
    this.replaceMovements(tripId, (list) => list.map((m) => (m.id === movementId ? confirmed.value : m)));
    return confirmed;
  }

  async deleteMovement(tripId: string, movementId: string): Promise<void> {
    await this.repository.deleteMovement(movementId);
    this.replaceMovements(tripId, (list) => list.filter((m) => m.id !== movementId));
  }

  /** Reads every trip and movement from storage, including past trips not yet loaded in memory. */
  async exportAll(): Promise<TripBackupData> {
    const trips = await this.repository.listTrips();
    const movementLists = await Promise.all(trips.map((t) => this.repository.listMovements(t.id)));
    return { trips, movements: movementLists.flat() };
  }

  /** Merges backed-up trips and movements without overwriting existing data or creating two active trips. */
  async importAll(trips: readonly Trip[], movements: readonly TripMovement[]): Promise<TripImportSummary> {
    await this.load();
    const existingTripIds = new Set(this.tripList().map((t) => t.id));
    let hasActive = this.activeTrip() !== null;
    let importedTrips = 0;
    let duplicateTrips = 0;

    for (const trip of trips) {
      if (existingTripIds.has(trip.id)) {
        duplicateTrips++;
        continue;
      }
      const toSave = trip.status === 'active' && hasActive ? completeTrip(trip, this.clock.now()) : trip;
      if (toSave.status === 'active') hasActive = true;
      await this.repository.saveTrip(toSave);
      existingTripIds.add(toSave.id);
      this.tripList.update((list) => [...list, toSave]);
      this.movementsByTrip.update((all) => (toSave.id in all ? all : { ...all, [toSave.id]: [] }));
      importedTrips++;
    }

    const byTrip = new Map<string, TripMovement[]>();
    for (const movement of movements) {
      if (!existingTripIds.has(movement.tripId)) continue;
      const bucket = byTrip.get(movement.tripId);
      if (bucket) bucket.push(movement);
      else byTrip.set(movement.tripId, [movement]);
    }

    // Collect movement IDs across all existing trips so a cross-trip ID collision never overwrites another trip's movement.
    const existingByTrip = new Map<string, readonly TripMovement[]>();
    const existingMovementIds = new Set<string>();
    for (const trip of this.tripList()) {
      const list = await this.repository.listMovements(trip.id);
      existingByTrip.set(trip.id, list);
      for (const m of list) existingMovementIds.add(m.id);
    }

    let importedMovements = 0;
    let duplicateMovements = 0;
    for (const [tripId, incoming] of byTrip) {
      const existing = existingByTrip.get(tripId) ?? [];
      const added: TripMovement[] = [];
      for (const movement of incoming) {
        if (existingMovementIds.has(movement.id)) {
          duplicateMovements++;
          continue;
        }
        await this.repository.saveMovement(movement);
        existingMovementIds.add(movement.id);
        added.push(movement);
        importedMovements++;
      }
      if (added.length > 0 || tripId in this.movementsByTrip()) {
        this.movementsByTrip.update((all) => ({
          ...all,
          [tripId]: [...existing, ...added].sort(byNewest),
        }));
      }
    }

    return { trips: importedTrips, movements: importedMovements, duplicateTrips, duplicateMovements };
  }

  private async addMovement(movement: TripMovement): Promise<void> {
    await this.repository.saveMovement(movement);
    this.replaceMovements(movement.tripId, (list) => [...list, movement].sort(byNewest));
  }

  private async saveTrip(trip: Trip): Promise<void> {
    await this.repository.saveTrip(trip);
    this.tripList.update((trips) => trips.map((t) => (t.id === trip.id ? trip : t)));
  }

  private replaceMovements(tripId: string, change: (list: readonly TripMovement[]) => readonly TripMovement[]): void {
    this.movementsByTrip.update((all) => ({ ...all, [tripId]: change(all[tripId] ?? []) }));
  }

  private context() {
    return { id: this.ids.next(), now: this.clock.now() };
  }
}
