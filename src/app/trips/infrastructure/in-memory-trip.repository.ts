import { Injectable } from '@angular/core';
import type { TripRepository } from '../application/ports/trip.repository';
import type { Trip, TripMovement } from '../domain/trip';

@Injectable()
export class InMemoryTripRepository implements TripRepository {
  private readonly trips = new Map<string, Trip>();
  private readonly movements = new Map<string, TripMovement>();

  async listTrips(): Promise<readonly Trip[]> {
    return [...this.trips.values()];
  }

  async saveTrip(trip: Trip): Promise<void> {
    this.trips.set(trip.id, trip);
  }

  async listMovements(tripId: string): Promise<readonly TripMovement[]> {
    return [...this.movements.values()].filter((m) => m.tripId === tripId);
  }

  async saveMovement(movement: TripMovement): Promise<void> {
    this.movements.set(movement.id, movement);
  }

  async deleteMovement(id: string): Promise<void> {
    this.movements.delete(id);
  }
}
