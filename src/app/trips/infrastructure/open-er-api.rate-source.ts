import { Injectable } from '@angular/core';
import type { RateSource } from '../application/ports/rate-source';
import type { RateTable } from '../domain/rates';

export const RATES_URL = 'https://open.er-api.com/v6/latest/USD';
export const RATES_STORAGE_KEY = 'pp.trips.rates';
const TIMEOUT_MS = 8000;

/** Free public rates (updated daily, CORS open). The last table is kept in localStorage for offline use. */
@Injectable()
export class OpenErApiRateSource implements RateSource {
  cached(): RateTable | null {
    try {
      return parseTable(JSON.parse(localStorage.getItem(RATES_STORAGE_KEY) ?? 'null'));
    } catch {
      return null;
    }
  }

  async fetchLatest(): Promise<RateTable | null> {
    try {
      const response = await fetch(RATES_URL, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
      if (!response.ok) return null;
      const body = (await response.json()) as { result?: string; rates?: Record<string, number> };
      if (body.result !== 'success') return null;
      const table = parseTable({ base: 'USD', rates: body.rates, fetchedAt: new Date().toISOString() });
      if (table) localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify(table));
      return table;
    } catch {
      return null;
    }
  }
}

export function parseTable(value: unknown): RateTable | null {
  const table = value as Partial<RateTable> | null;
  if (!table || typeof table.base !== 'string' || typeof table.fetchedAt !== 'string') return null;
  if (!table.rates || typeof table.rates !== 'object') return null;
  return { base: table.base, rates: table.rates, fetchedAt: table.fetchedAt };
}
