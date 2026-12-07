import type { Category, Expense, PaymentMethod } from '@pp/expenses';
import { DomainError, err, ok, parseCurrency, type Result } from '@pp/shared/kernel';
import { isTripCategory, type Trip, type TripMovement } from '@pp/trips';

export const BACKUP_FORMAT = 'pica-pica-backup';
export const BACKUP_VERSION = 2;

export interface BackupSettings {
  readonly theme: 'system' | 'light' | 'dark';
  readonly defaultCurrency: string;
  readonly antThresholdMinor: number;
}

/** Everything the user created, as plain JSON. Deleted expenses are not part of a backup. */
export interface BackupFile {
  readonly format: typeof BACKUP_FORMAT;
  readonly version: 1 | typeof BACKUP_VERSION;
  readonly exportedAt: string;
  readonly settings: BackupSettings;
  readonly categories: readonly Category[];
  readonly methods: readonly PaymentMethod[];
  readonly expenses: readonly Expense[];
  readonly trips: readonly Trip[];
  readonly tripMovements: readonly TripMovement[];
}

export class BackupFormatError extends DomainError {
  readonly code = 'BACKUP_FORMAT';

  constructor(reason = 'This file is not a Pica-Pica backup') {
    super(reason);
  }
}

type Json = Record<string, unknown>;
const RATE_SOURCES: ReadonlySet<string> = new Set(['same', 'cash', 'market', 'manual']);
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPositiveNumber = (v: unknown): v is number => isNumber(v) && v > 0;
const isNullableString = (v: unknown): boolean => v === null || isString(v);
const validCurrency = (v: unknown): boolean => isString(v) && parseCurrency(v).ok;
const validCanonicalCurrency = (v: unknown): v is string => {
  if (!isString(v)) return false;
  const parsed = parseCurrency(v);
  return parsed.ok && parsed.value === v;
};
const validMoney = (v: unknown, minMinor: number): v is { amountMinor: number; currency: string } =>
  isRecord(v) &&
  typeof v['amountMinor'] === 'number' &&
  Number.isSafeInteger(v['amountMinor']) &&
  v['amountMinor'] >= minMinor &&
  validCanonicalCurrency(v['currency']);
const validPositiveMoney = (v: unknown): v is { amountMinor: number; currency: string } => validMoney(v, 1);
const validNonNegativeMoney = (v: unknown): v is { amountMinor: number; currency: string } => validMoney(v, 0);

const validCategory = (c: unknown): boolean =>
  isRecord(c) && isString(c['id']) && isString(c['name']) && isString(c['emoji']) && isString(c['color']) &&
  typeof c['archived'] === 'boolean' && isNumber(c['position']) &&
  (c['antSpending'] === undefined || typeof c['antSpending'] === 'boolean');

const validMethod = (m: unknown): boolean =>
  isRecord(m) && isString(m['id']) && isString(m['name']) && isString(m['kind']) &&
  typeof m['archived'] === 'boolean' && isNumber(m['position']);

const validExpense = (e: unknown): boolean => {
  if (!isRecord(e) || !isRecord(e['amount'])) return false;
  const amount = e['amount'];
  return (
    isString(e['id']) && isString(e['what']) && isNumber(amount['amountMinor']) && validCurrency(amount['currency']) &&
    isString(e['categoryId']) && isString(e['paymentMethodId']) &&
    isString(e['occurredAt']) && isNullableString(e['place']) && isNullableString(e['note'])
  );
};

const validSettings = (s: unknown): boolean =>
  isRecord(s) && ['system', 'light', 'dark'].includes(s['theme'] as string) && validCurrency(s['defaultCurrency']) &&
  isNumber(s['antThresholdMinor']) && s['antThresholdMinor'] > 0;

const validTrip = (t: unknown): boolean => {
  if (!isRecord(t) || !isString(t['id']) || !isString(t['name'])) return false;
  if (!validCanonicalCurrency(t['baseCurrency']) || !validCanonicalCurrency(t['destinationCurrency']) || !validCanonicalCurrency(t['cardCurrency'])) {
    return false;
  }
  const budget = t['budget'];
  if (budget !== null && !(validPositiveMoney(budget) && budget.currency === t['baseCurrency'])) return false;
  const status = t['status'];
  const endedAt = t['endedAt'];
  const validStatus =
    (status === 'active' && endedAt === null) ||
    (status === 'completed' && isString(endedAt));
  return validStatus && isString(t['createdAt']);
};

const validCardCharge = (c: unknown): boolean => {
  if (!isRecord(c) || !validNonNegativeMoney(c['estimated']) || !isPositiveNumber(c['baseRatePerCard'])) return false;
  const confirmed = c['confirmed'];
  return confirmed === null || (validPositiveMoney(confirmed) && confirmed.currency === c['estimated'].currency);
};

const validTripMovement = (m: unknown): boolean => {
  if (!isRecord(m) || !isString(m['id']) || !isString(m['tripId']) || !isString(m['occurredAt']) || !isString(m['createdAt'])) {
    return false;
  }
  if (m['kind'] === 'exchange') {
    return (
      validPositiveMoney(m['from']) &&
      validPositiveMoney(m['to']) &&
      m['from'].currency !== m['to'].currency &&
      isNullableString(m['note'])
    );
  }
  if (m['kind'] === 'expense') {
    const payment = m['payment'];
    if (payment !== 'cash' && payment !== 'card') return false;
    const card = m['card'];
    if (payment === 'cash' && card !== null) return false;
    return (
      isString(m['what']) && isString(m['categoryKey']) && isTripCategory(m['categoryKey']) &&
      validPositiveMoney(m['amount']) &&
      validNonNegativeMoney(m['base']) && isPositiveNumber(m['baseRate']) &&
      isString(m['rateSource']) && RATE_SOURCES.has(m['rateSource']) &&
      (card === null || validCardCharge(card))
    );
  }
  return false;
};

export function buildBackup(data: Omit<BackupFile, 'format' | 'version'>): BackupFile {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, ...data };
}

/** Parses and validates a backup (v1 or v2). Nothing is read from a file that fails any check. */
export function parseBackup(text: string): Result<BackupFile, BackupFormatError> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return err(new BackupFormatError());
  }
  if (!isRecord(data) || data['format'] !== BACKUP_FORMAT) return err(new BackupFormatError());
  const version = data['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return err(new BackupFormatError());
  if (version > BACKUP_VERSION) return err(new BackupFormatError('This backup comes from a newer version of the app'));

  const { settings, categories, methods, expenses } = data;
  const trips = version === 1 && data['trips'] === undefined ? [] : data['trips'];
  const tripMovements = version === 1 && data['tripMovements'] === undefined ? [] : data['tripMovements'];
  const ok_ =
    isString(data['exportedAt']) && validSettings(settings) &&
    Array.isArray(categories) && categories.every(validCategory) &&
    Array.isArray(methods) && methods.every(validMethod) &&
    Array.isArray(expenses) && expenses.every(validExpense) &&
    Array.isArray(trips) && trips.every(validTrip) &&
    Array.isArray(tripMovements) && tripMovements.every(validTripMovement);
  if (!ok_) return err(new BackupFormatError());
  return ok({
    ...(data as unknown as BackupFile),
    trips: trips as readonly Trip[],
    tripMovements: tripMovements as readonly TripMovement[],
  });
}
