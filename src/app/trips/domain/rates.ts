/** Market rates as published: units of each currency per one unit of `base`. */
export interface RateTable {
  readonly base: string;
  readonly rates: Readonly<Record<string, number>>;
  readonly fetchedAt: string;
}

/** Units of `to` per one unit of `from`; null when the rate is unknown. */
export type RateLookup = (from: string, to: string) => number | null;

/** Crosses two currencies through the table base (CLP -> PEN = PEN/USD over CLP/USD). */
export function rateBetween(table: RateTable, from: string, to: string): number | null {
  if (from === to) return 1;
  const fromRate = table.rates[from];
  const toRate = table.rates[to];
  if (!isPositive(fromRate) || !isPositive(toRate)) return null;
  return toRate / fromRate;
}

export const lookupIn =
  (table: RateTable | null): RateLookup =>
  (from, to) =>
    from === to ? 1 : table ? rateBetween(table, from, to) : null;

const isPositive = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
