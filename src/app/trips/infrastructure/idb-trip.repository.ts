import { Injectable, inject } from '@angular/core';
import { IDB_DATABASE } from '@pp/shared/di';
import type { TripRepository } from '../application/ports/trip.repository';
import type { Trip, TripMovement } from '../domain/trip';
import { movementFromRecord, movementToRecord, tripFromRecord, tripToRecord } from './trip-records';

@Injectable()
export class IdbTripRepository implements TripRepository {
  private readonly database = inject(IDB_DATABASE);

  async listTrips(): Promise<readonly Trip[]> {
    const db = await this.database;
    return (await db.getAll('trips')).map(tripFromRecord).filter((t): t is Trip => t !== null);
  }

  async saveTrip(trip: Trip): Promise<void> {
    const db = await this.database;
    await db.put('trips', tripToRecord(trip));
  }

  async listMovements(tripId: string): Promise<readonly TripMovement[]> {
    const db = await this.database;
    const records = await db.getAllFromIndex('tripMovements', 'by_tripId', tripId);
    return records.map(movementFromRecord).filter((m): m is TripMovement => m !== null);
  }

  async saveMovement(movement: TripMovement): Promise<void> {
    const db = await this.database;
    await db.put('tripMovements', movementToRecord(movement));
  }

  async deleteMovement(id: string): Promise<void> {
    const db = await this.database;
    await db.delete('tripMovements', id);
  }
}
