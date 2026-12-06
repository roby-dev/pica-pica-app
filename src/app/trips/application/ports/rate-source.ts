import { InjectionToken } from '@angular/core';
import type { RateTable } from '../../domain/rates';

/** Market exchange rates: the last saved table right away, a fresh one from the network on demand. */
export interface RateSource {
  cached(): RateTable | null;
  /** Fetches and saves the latest table; null when offline or the provider fails. */
  fetchLatest(): Promise<RateTable | null>;
}

export const RATE_SOURCE = new InjectionToken<RateSource>('RateSource');
