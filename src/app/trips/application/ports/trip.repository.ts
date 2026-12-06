import { InjectionToken } from '@angular/core';
import type { Trip, TripMovement } from '../../domain/trip';

export interface TripRepository {
  listTrips(): Promise<readonly Trip[]>;
  saveTrip(trip: Trip): Promise<void>;
  listMovements(tripId: string): Promise<readonly TripMovement[]>;
  saveMovement(movement: TripMovement): Promise<void>;
  deleteMovement(id: string): Promise<void>;
}

export const TRIP_REPOSITORY = new InjectionToken<TripRepository>('TripRepository');
