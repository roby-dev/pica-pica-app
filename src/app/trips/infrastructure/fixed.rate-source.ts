import type { RateSource } from '../application/ports/rate-source';
import type { RateTable } from '../domain/rates';

/** Offline double for tests: returns the given table, never touches the network. */
export class FixedRateSource implements RateSource {
  constructor(private table: RateTable | null = null) {}

  cached(): RateTable | null {
    return this.table;
  }

  async fetchLatest(): Promise<RateTable | null> {
    return this.table;
  }

  set(table: RateTable | null): void {
    this.table = table;
  }
}
