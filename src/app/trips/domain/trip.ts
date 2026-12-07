import {
  DomainError,
  Money,
  err,
  minorExponent,
  ok,
  parseCurrency,
  type CurrencyCode,
  type Result,
} from '@pp/shared/kernel';
import type { RateLookup } from './rates';
import { isTripCategory, type TripCategoryKey } from './trip-categories';

export type TripStatus = 'active' | 'completed';
export type TripPayment = 'cash' | 'card';
/** Where an expense's base value came from: no conversion, the cash actually exchanged, or the market. */
export type RateSource = 'same' | 'cash' | 'market' | 'manual';

export class TripValidationError extends DomainError {
  readonly code = 'TRIP_INVALID';
}

export interface Trip {
  readonly id: string;
  readonly name: string;
  /** Currency every total is consolidated in (PEN). */
  readonly baseCurrency: CurrencyCode;
  /** Local cash currency (CLP). */
  readonly destinationCurrency: CurrencyCode;
  /** Currency a dual-currency credit card bills foreign purchases in (USD). */
  readonly cardCurrency: CurrencyCode;
  readonly budget: Money | null;
  readonly status: TripStatus;
  readonly createdAt: string;
  readonly endedAt: string | null;
}

/** Cash moved between currencies. Never spending: it only changes which wallet holds the money. */
export interface TripExchange {
  readonly kind: 'exchange';
  readonly id: string;
  readonly tripId: string;
  readonly from: Money;
  readonly to: Money;
  readonly note: string | null;
  readonly occurredAt: string;
  readonly createdAt: string;
}

export interface CardCharge {
  /** Charge expected at the market rate when the purchase was made. */
  readonly estimated: Money;
  /** Charge the bank actually billed, once the user checks the statement. */
  readonly confirmed: Money | null;
  /** Base units per card unit at purchase time, used to value the confirmed charge. */
  readonly baseRatePerCard: number;
}

export interface TripExpense {
  readonly kind: 'expense';
  readonly id: string;
  readonly tripId: string;
  readonly what: string;
  readonly categoryKey: TripCategoryKey;
  /** As printed on the ticket. */
  readonly amount: Money;
  readonly payment: TripPayment;
  /** Frozen equivalent in the trip base currency: later rate moves never change it. */
  readonly base: Money;
  /** Base units per unit of `amount`. */
  readonly baseRate: number;
  readonly rateSource: RateSource;
  readonly card: CardCharge | null;
  readonly occurredAt: string;
  readonly createdAt: string;
}

export type TripMovement = TripExchange | TripExpense;

export interface MovementContext {
  readonly id: string;
  readonly now: Date;
}

export interface TripInput {
  readonly name: string;
  readonly baseCurrency: string;
  readonly destinationCurrency: string;
  readonly cardCurrency: string;
  readonly budgetMinor: number | null;
}

export function createTrip(input: TripInput, context: MovementContext): Result<Trip, TripValidationError> {
  const name = input.name.trim();
  if (!name) return err(new TripValidationError('Ponle un nombre al viaje.'));
  const base = parseCurrency(input.baseCurrency);
  const destination = parseCurrency(input.destinationCurrency);
  const card = parseCurrency(input.cardCurrency);
  if (!base.ok || !destination.ok || !card.ok) return err(new TripValidationError('Moneda no válida.'));
  if (input.budgetMinor !== null && !(Number.isSafeInteger(input.budgetMinor) && input.budgetMinor > 0)) {
    return err(new TripValidationError('El presupuesto debe ser mayor a cero.'));
  }
  return ok({
    id: context.id,
    name: name.slice(0, 60),
    baseCurrency: base.value,
    destinationCurrency: destination.value,
    cardCurrency: card.value,
    budget: input.budgetMinor === null ? null : Money.fromMinor(input.budgetMinor, base.value),
    status: 'active',
    createdAt: context.now.toISOString(),
    endedAt: null,
  });
}

export const completeTrip = (trip: Trip, now: Date): Trip => ({
  ...trip,
  status: 'completed',
  endedAt: now.toISOString(),
});

export const reopenTrip = (trip: Trip): Trip => ({ ...trip, status: 'active', endedAt: null });

export interface ExchangeInput {
  readonly from: Money;
  readonly to: Money;
  readonly note: string | null;
  readonly occurredAt: string;
}

export function recordExchange(
  trip: Trip,
  input: ExchangeInput,
  context: MovementContext,
): Result<TripExchange, TripValidationError> {
  if (input.from.currency === input.to.currency) {
    return err(new TripValidationError('El cambio debe ser entre dos monedas distintas.'));
  }
  if (input.from.amountMinor <= 0 || input.to.amountMinor <= 0) {
    return err(new TripValidationError('Ingresa cuánto entregaste y cuánto recibiste.'));
  }
  return ok({
    kind: 'exchange',
    id: context.id,
    tripId: trip.id,
    from: input.from,
    to: input.to,
    note: input.note?.trim() || null,
    occurredAt: input.occurredAt,
    createdAt: context.now.toISOString(),
  });
}

export interface ExpenseInput {
  readonly what: string;
  readonly categoryKey: string;
  readonly amount: Money;
  readonly payment: TripPayment;
  readonly occurredAt: string;
  /** Base units per unit of `amount`, typed by the user when no other rate is available. */
  readonly manualBaseRate?: number | null;
}

/** Values the expense in the base currency at the rate that applies to how it was paid. */
export function recordExpense(
  trip: Trip,
  movements: readonly TripMovement[],
  input: ExpenseInput,
  market: RateLookup,
  context: MovementContext,
): Result<TripExpense, TripValidationError> {
  if (input.amount.amountMinor <= 0) return err(new TripValidationError('El monto debe ser mayor a cero.'));
  if (!isTripCategory(input.categoryKey)) return err(new TripValidationError('Elige una categoría.'));

  const original = input.amount.currency;
  const valuation = valueInBase(trip, movements, input, market);
  if (!valuation) {
    return err(new TripValidationError('Sin tipo de cambio: conéctate un momento o ingresa la tasa a mano.'));
  }

  let card: CardCharge | null = null;
  if (input.payment === 'card' && original !== trip.baseCurrency) {
    const toCard = market(original, trip.cardCurrency);
    const cardToBase = market(trip.cardCurrency, trip.baseCurrency);
    if (toCard !== null && cardToBase !== null) {
      card = {
        estimated: convert(input.amount, toCard, trip.cardCurrency),
        confirmed: null,
        baseRatePerCard: cardToBase,
      };
    }
  }

  return ok({
    kind: 'expense',
    id: context.id,
    tripId: trip.id,
    what: input.what.trim().slice(0, 60) || 'Gasto',
    categoryKey: input.categoryKey,
    amount: input.amount,
    payment: input.payment,
    base: convert(input.amount, valuation.rate, trip.baseCurrency),
    baseRate: valuation.rate,
    rateSource: valuation.source,
    card,
    occurredAt: input.occurredAt,
    createdAt: context.now.toISOString(),
  });
}

function valueInBase(
  trip: Trip,
  movements: readonly TripMovement[],
  input: ExpenseInput,
  market: RateLookup,
): { rate: number; source: RateSource } | null {
  const original = input.amount.currency;
  if (original === trip.baseCurrency) return { rate: 1, source: 'same' };
  if (input.payment === 'cash') {
    const cash = cashRate(movements, original, trip.baseCurrency);
    if (cash !== null) return { rate: cash, source: 'cash' };
  }
  const rate = market(original, trip.baseCurrency);
  if (rate !== null) return { rate, source: 'market' };
  const manual = input.manualBaseRate;
  if (typeof manual === 'number' && Number.isFinite(manual) && manual > 0) return { rate: manual, source: 'manual' };
  return null;
}

/** Stores what the bank billed and revalues the expense from it. */
export function confirmCardCharge(
  expense: TripExpense,
  charged: Money,
): Result<TripExpense, TripValidationError> {
  if (!expense.card) return err(new TripValidationError('Este gasto no tiene cargo en tarjeta.'));
  if (charged.currency !== expense.card.estimated.currency || charged.amountMinor <= 0) {
    return err(new TripValidationError('Ingresa el monto cobrado por el banco.'));
  }
  return ok({
    ...expense,
    card: { ...expense.card, confirmed: charged },
    base: convert(charged, expense.card.baseRatePerCard, expense.base.currency),
  });
}

/**
 * Base units per unit of `cash`, weighted over every exchange from base into it.
 * Null when that cash was never bought, so callers fall back to the market.
 */
export function cashRate(
  movements: readonly TripMovement[],
  cash: CurrencyCode,
  base: CurrencyCode,
): number | null {
  let paid = 0;
  let received = 0;
  for (const movement of movements) {
    if (movement.kind !== 'exchange') continue;
    if (movement.from.currency === base && movement.to.currency === cash) {
      paid += Money.toMajor(movement.from);
      received += Money.toMajor(movement.to);
    }
  }
  return received > 0 ? paid / received : null;
}

/** Cash on hand in one currency: exchanged in, minus exchanged out, minus cash spent. */
export function cashBalance(movements: readonly TripMovement[], cash: CurrencyCode): Money {
  let minor = 0;
  for (const movement of movements) {
    if (movement.kind === 'exchange') {
      if (movement.to.currency === cash) minor += movement.to.amountMinor;
      if (movement.from.currency === cash) minor -= movement.from.amountMinor;
    } else if (movement.payment === 'cash' && movement.amount.currency === cash) {
      minor -= movement.amount.amountMinor;
    }
  }
  return Money.fromMinor(minor, cash);
}

export interface CategoryTotal {
  readonly key: TripCategoryKey;
  readonly total: Money;
  readonly count: number;
}

export interface CashFlowSummary {
  /** Base currency converted into destination cash (base -> destination). */
  readonly exchangedIn: Money;
  /** Base currency recovered from destination cash (destination -> base). */
  readonly exchangedOut: Money;
  /** Destination cash handed back when converting to base. */
  readonly returnedDestination: Money;
  /** Recovered base minus what those destination units cost at `cashRate` (negative = FX spread loss). */
  readonly exchangeDiff: Money | null;
}

export interface TripSummary {
  readonly spent: Money;
  /** Cash budget: only cash expenses count against it; card charges are tracked apart. */
  readonly budget: Money | null;
  /** Budget minus cash spent; card expenses never reduce it. */
  readonly remaining: Money | null;
  readonly byCategory: readonly CategoryTotal[];
  readonly byPayment: { readonly cash: Money; readonly card: Money };
  readonly cashLeft: Money;
  readonly cashRate: number | null;
  readonly cashFlow: CashFlowSummary;
  readonly card: {
    /** Estimated charges still waiting for the statement. */
    readonly pending: Money;
    /** What the bank billed for the confirmed ones. */
    readonly confirmed: Money;
    /** What those confirmed ones were estimated at, to compare against `confirmed`. */
    readonly confirmedEstimate: Money;
  };
  readonly expenseCount: number;
}

export function summarizeTrip(trip: Trip, movements: readonly TripMovement[]): TripSummary {
  const base = trip.baseCurrency;
  const destination = trip.destinationCurrency;
  const card = trip.cardCurrency;
  let spent = 0;
  let cash = 0;
  let onCard = 0;
  let pending = 0;
  let confirmed = 0;
  let confirmedEstimate = 0;
  let expenseCount = 0;
  let exchangedIn = 0;
  let exchangedOut = 0;
  let returnedDestination = 0;
  const categories = new Map<TripCategoryKey, { minor: number; count: number }>();

  for (const movement of movements) {
    if (movement.kind === 'exchange') {
      if (movement.from.currency === base && movement.to.currency === destination) {
        exchangedIn += movement.from.amountMinor;
      } else if (movement.from.currency === destination && movement.to.currency === base) {
        returnedDestination += movement.from.amountMinor;
        exchangedOut += movement.to.amountMinor;
      }
      continue;
    }
    if (movement.base.currency !== base) continue;
    expenseCount++;
    spent += movement.base.amountMinor;
    if (movement.payment === 'cash') cash += movement.base.amountMinor;
    else onCard += movement.base.amountMinor;

    const entry = categories.get(movement.categoryKey) ?? { minor: 0, count: 0 };
    categories.set(movement.categoryKey, { minor: entry.minor + movement.base.amountMinor, count: entry.count + 1 });

    const charge = movement.card;
    if (charge && charge.estimated.currency === card) {
      if (charge.confirmed) {
        confirmed += charge.confirmed.amountMinor;
        confirmedEstimate += charge.estimated.amountMinor;
      } else {
        pending += charge.estimated.amountMinor;
      }
    }
  }

  const byCategory = [...categories]
    .map(([key, { minor, count }]) => ({ key, total: Money.fromMinor(minor, base), count }))
    .sort((a, b) => b.total.amountMinor - a.total.amountMinor);

  const avgCashRate = cashRate(movements, destination, base);
  const returnedDestMoney = Money.fromMinor(returnedDestination, destination);
  const exchangeDiff =
    returnedDestination > 0 && avgCashRate !== null
      ? Money.fromMinor(exchangedOut - convert(returnedDestMoney, avgCashRate, base).amountMinor, base)
      : null;

  return {
    spent: Money.fromMinor(spent, base),
    budget: trip.budget,
    remaining: trip.budget ? Money.fromMinor(trip.budget.amountMinor - cash, base) : null,
    byCategory,
    byPayment: { cash: Money.fromMinor(cash, base), card: Money.fromMinor(onCard, base) },
    cashLeft: cashBalance(movements, destination),
    cashRate: avgCashRate,
    cashFlow: {
      exchangedIn: Money.fromMinor(exchangedIn, base),
      exchangedOut: Money.fromMinor(exchangedOut, base),
      returnedDestination: returnedDestMoney,
      exchangeDiff,
    },
    card: {
      pending: Money.fromMinor(pending, card),
      confirmed: Money.fromMinor(confirmed, card),
      confirmedEstimate: Money.fromMinor(confirmedEstimate, card),
    },
    expenseCount,
  };
}

/** Converts at `rate` (target units per source unit), rounding half up in the target's minor unit. */
export function convert(amount: Money, rate: number, target: CurrencyCode): Money {
  const shift = minorExponent(target) - minorExponent(amount.currency);
  const raw = amount.amountMinor * rate * 10 ** shift;
  // toPrecision drops binary noise (5246.4999999 -> 5246.5) before rounding.
  return Money.fromMinor(Math.round(Number(raw.toPrecision(12))), target);
}
