import { Money, parseCurrency } from '@pp/shared/kernel';
import type { MoneyRecord, TripMovementRecord, TripRecord } from '@pp/shared/persistence';
import { isTripCategory } from '../domain/trip-categories';
import type { CardCharge, RateSource, Trip, TripMovement } from '../domain/trip';

const RATE_SOURCES: ReadonlySet<string> = new Set(['same', 'cash', 'market', 'manual']);

export const tripToRecord = (trip: Trip): TripRecord => structuredClone({ ...trip }) as TripRecord;

export const movementToRecord = (movement: TripMovement): TripMovementRecord =>
  structuredClone({ ...movement }) as unknown as TripMovementRecord;

function money(value: unknown): Money | null {
  const record = value as MoneyRecord | null | undefined;
  if (!record || !Number.isSafeInteger(record.amountMinor)) return null;
  const code = parseCurrency(String(record.currency));
  return code.ok ? Money.fromMinor(record.amountMinor, code.value) : null;
}

/** Validates currencies through the domain parser; unreadable records are skipped. */
export function tripFromRecord(record: TripRecord): Trip | null {
  const base = parseCurrency(record.baseCurrency);
  const destination = parseCurrency(record.destinationCurrency);
  const card = parseCurrency(record.cardCurrency);
  if (!base.ok || !destination.ok || !card.ok) return null;
  if (record.status !== 'active' && record.status !== 'completed') return null;
  return {
    id: record.id,
    name: record.name,
    baseCurrency: base.value,
    destinationCurrency: destination.value,
    cardCurrency: card.value,
    budget: record.budget ? money(record.budget) : null,
    status: record.status,
    createdAt: record.createdAt,
    endedAt: record.endedAt,
  };
}

export function movementFromRecord(record: TripMovementRecord): TripMovement | null {
  const common = { id: record.id, tripId: record.tripId, occurredAt: record.occurredAt, createdAt: record.createdAt };
  if (record.kind === 'exchange') {
    const from = money(record['from']);
    const to = money(record['to']);
    if (!from || !to) return null;
    return { kind: 'exchange', ...common, from, to, note: (record['note'] as string | null) ?? null };
  }
  if (record.kind !== 'expense') return null;

  const amount = money(record['amount']);
  const base = money(record['base']);
  const categoryKey = String(record['categoryKey']);
  const payment = record['payment'];
  const rateSource = String(record['rateSource']);
  if (!amount || !base || !isTripCategory(categoryKey) || (payment !== 'cash' && payment !== 'card')) return null;
  const baseRate = Number(record['baseRate']);
  if (!(Number.isFinite(baseRate) && baseRate > 0)) return null;

  let card: CardCharge | null = null;
  const rawCard = record['card'] as { estimated: unknown; confirmed: unknown; baseRatePerCard: number } | null;
  if (rawCard) {
    const estimated = money(rawCard.estimated);
    const baseRatePerCard = Number(rawCard.baseRatePerCard);
    if (!estimated || !(Number.isFinite(baseRatePerCard) && baseRatePerCard > 0)) return null;
    card = { estimated, confirmed: money(rawCard.confirmed), baseRatePerCard };
  }

  return {
    kind: 'expense',
    ...common,
    what: String(record['what'] ?? ''),
    categoryKey,
    amount,
    payment,
    base,
    baseRate,
    rateSource: (RATE_SOURCES.has(rateSource) ? rateSource : 'market') as RateSource,
    card,
  };
}
