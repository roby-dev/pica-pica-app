import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CLOCK, ID_GENERATOR } from '@pp/shared/di';
import { FakeClock, SequentialIdGenerator } from '@pp/shared/testing';
import { RATE_SOURCE } from '../../../application/ports/rate-source';
import { TRIP_REPOSITORY } from '../../../application/ports/trip.repository';
import { TripsStore } from '../../../application/trips.store';
import { FixedRateSource } from '../../../infrastructure/fixed.rate-source';
import { InMemoryTripRepository } from '../../../infrastructure/in-memory-trip.repository';
import { tripsRoutes } from '../../../trips.routes';

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const settle = async (harness: RouterTestingHarness) => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    harness.detectChanges();
  }
};

async function boot(url: string) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(tripsRoutes, withComponentInputBinding()),
      { provide: CLOCK, useValue: new FakeClock(new Date('2026-12-06T10:00:00-05:00')) },
      { provide: ID_GENERATOR, useValue: new SequentialIdGenerator() },
      { provide: TRIP_REPOSITORY, useClass: InMemoryTripRepository },
      {
        provide: RATE_SOURCE,
        useValue: new FixedRateSource({
          base: 'USD',
          rates: { USD: 1, PEN: 3.5, CLP: 1000 },
          fetchedAt: '2026-12-06T14:00:00Z',
        }),
      },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  await settle(harness);
  return harness;
}

const button = (root: Element, label: string) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) => text(b) === label)!;

describe('Trip pages', () => {
  it('starts a trip from the form and shows the dashboard', async () => {
    const harness = await boot('/trip');
    const root = harness.routeNativeElement!;
    const name = root.querySelector<HTMLInputElement>('input[placeholder="Arica Dic 2026"]')!;
    name.value = 'Arica';
    name.dispatchEvent(new Event('input'));
    button(root, 'Empezar viaje').click();
    await settle(harness);

    await vi.waitFor(() => {
      harness.detectChanges();
      expect(text(root)).toContain('Efectivo CLP');
    });
    expect(text(root)).toContain('Arica');
    expect(text(root)).toContain('Registra tu primer cambio');
  });

  it('converts a local price and hands it to the expense form', async () => {
    const harness = await boot('/trip');
    await TestBed.inject(TripsStore).createTrip({
      name: 'Arica',
      baseCurrency: 'PEN',
      destinationCurrency: 'CLP',
      cardCurrency: 'USD',
      budgetMinor: null,
    });
    await harness.navigateByUrl('/trip/calculator');
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(harness.routeNativeElement!.querySelector('pp-amount-input input')).not.toBeNull();
    });
    const root = harness.routeNativeElement!;
    const amount = root.querySelector<HTMLInputElement>('pp-amount-input input')!;
    amount.value = '14990';
    amount.dispatchEvent(new Event('input'));
    harness.detectChanges();

    expect(text(root)).toContain('52.47');
    expect(text(root)).toContain('14.99');

    button(root, 'Registrar tarjeta').click();
    await settle(harness);
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(TestBed.inject(Router).url).toBe('/trip/expense?amount=14990&currency=CLP&method=card');
      expect(text(harness.routeNativeElement!)).toContain('Cargo estimado en tarjeta: ≈ USD 14.99');
    });
  });
});
