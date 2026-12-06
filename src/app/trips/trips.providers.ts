import { makeEnvironmentProviders } from '@angular/core';
import { RATE_SOURCE } from './application/ports/rate-source';
import { TRIP_REPOSITORY } from './application/ports/trip.repository';
import { FixedRateSource } from './infrastructure/fixed.rate-source';
import { IdbTripRepository } from './infrastructure/idb-trip.repository';
import { InMemoryTripRepository } from './infrastructure/in-memory-trip.repository';
import { OpenErApiRateSource } from './infrastructure/open-er-api.rate-source';

export interface TripsOptions {
  readonly persistence: 'indexeddb' | 'memory';
}

/** Binds trip storage and the rate provider. `memory` also keeps rates offline, for tests. */
export function provideTrips(options: TripsOptions) {
  const memory = options.persistence === 'memory';
  return makeEnvironmentProviders([
    { provide: TRIP_REPOSITORY, useClass: memory ? InMemoryTripRepository : IdbTripRepository },
    memory
      ? { provide: RATE_SOURCE, useFactory: () => new FixedRateSource() }
      : { provide: RATE_SOURCE, useClass: OpenErApiRateSource },
  ]);
}
