import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Money, type CurrencyCode } from '@pp/shared/kernel';
import { AmountInput, AppHeader, Chip, GlassSurface } from '@pp/shared/ui';
import { TripsStore } from '../../../application/trips.store';
import { cashRate, convert } from '../../../domain/trip';
import { formatAge, formatMoney, formatRatePerBase } from '../../components/trip-format';

/** In-store calculator: a local price in base currency (market and your cash rate) and the expected card charge. */
@Component({
  selector: 'pp-trip-calculator-page',
  imports: [AppHeader, GlassSurface, AmountInput, Chip],
  template: `
    <pp-app-header title="Calculadora" [subtitle]="ratesLine()" [showBack]="true" (back)="back()" />
    @if (store.activeTrip(); as trip) {
      <div class="flex flex-col gap-4 pb-28">
        <pp-glass-surface class="flex flex-col gap-3 p-4">
          <pp-amount-input [currency]="code()" [(valueMinor)]="amountMinor" [autofocus]="true" />
          <div class="flex flex-wrap justify-center gap-2">
            @for (c of currencies(); track c) {
              <pp-chip [label]="c" [selected]="c === code()" (toggled)="code.set(c)" />
            }
          </div>
        </pp-glass-surface>

        <pp-glass-surface class="flex flex-col divide-y divide-chip-border px-4">
          <div class="flex items-baseline justify-between gap-3 py-3">
            <div>
              <p class="font-semibold text-ink">💵 Con tu efectivo</p>
              <p class="text-xs text-ink-muted">{{ rate(cashRateValue(), trip.baseCurrency, code()) }}</p>
            </div>
            <p class="text-xl font-bold text-ink">{{ money(atCash()) }}</p>
          </div>
          <div class="flex items-baseline justify-between gap-3 py-3">
            <div>
              <p class="font-semibold text-ink">📈 A tasa de mercado</p>
              <p class="text-xs text-ink-muted">{{ rate(marketRate(), trip.baseCurrency, code()) }}</p>
            </div>
            <p class="text-xl font-bold text-ink">{{ money(atMarket()) }}</p>
          </div>
          <div class="flex items-baseline justify-between gap-3 py-3">
            <div>
              <p class="font-semibold text-ink">💳 Cargo en tarjeta</p>
              <p class="text-xs text-ink-muted">Estimado, sin comisiones del banco</p>
            </div>
            <p class="text-xl font-bold text-ink">{{ money(onCard()) }}</p>
          </div>
        </pp-glass-surface>

        @if (advice(); as text) {
          <p class="px-1 text-sm text-ink">{{ text }}</p>
        }

        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="min-h-14 rounded-pill bg-cta font-semibold text-on-cta disabled:opacity-50"
            [disabled]="!amountMinor()"
            (click)="register('cash')"
          >
            Registrar efectivo
          </button>
          <button
            type="button"
            class="glass min-h-14 font-semibold text-ink disabled:opacity-50"
            [disabled]="!amountMinor()"
            (click)="register('card')"
          >
            Registrar tarjeta
          </button>
        </div>
      </div>
    } @else {
      <p class="px-1 text-ink-muted">No hay un viaje activo.</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripCalculatorPage {
  protected readonly store = inject(TripsStore);
  private readonly router = inject(Router);

  protected readonly money = formatMoney;
  protected readonly rate = formatRatePerBase;

  protected readonly currencies = computed(() => {
    const trip = this.store.activeTrip();
    return trip ? [...new Set([trip.destinationCurrency, trip.cardCurrency, trip.baseCurrency])] : [];
  });
  protected readonly code = linkedSignal<CurrencyCode>(
    () => this.store.activeTrip()?.destinationCurrency ?? ('CLP' as CurrencyCode),
  );
  protected readonly amountMinor = signal<number | null>(null);

  private readonly amount = computed(() => {
    const minor = this.amountMinor();
    return minor ? Money.fromMinor(minor, this.code()) : null;
  });

  protected readonly cashRateValue = computed(() => {
    const trip = this.store.activeTrip();
    if (!trip) return null;
    return this.code() === trip.baseCurrency ? 1 : cashRate(this.store.activeMovements(), this.code(), trip.baseCurrency);
  });
  protected readonly marketRate = computed(() => {
    const trip = this.store.activeTrip();
    return trip ? this.store.market()(this.code(), trip.baseCurrency) : null;
  });

  protected readonly atCash = computed(() => this.convertTo(this.cashRateValue(), 'base'));
  protected readonly atMarket = computed(() => this.convertTo(this.marketRate(), 'base'));
  protected readonly onCard = computed(() => {
    const trip = this.store.activeTrip();
    return trip ? this.convertTo(this.store.market()(this.code(), trip.cardCurrency), 'card') : null;
  });

  /** Cash already bought is sunk, but its rate tells whether exchanging was the better deal. */
  protected readonly advice = computed(() => {
    const cash = this.atCash();
    const market = this.atMarket();
    if (!cash || !market || cash.amountMinor === market.amountMinor) return null;
    const diff = Money.fromMinor(Math.abs(cash.amountMinor - market.amountMinor), cash.currency);
    return cash.amountMinor < market.amountMinor
      ? `En efectivo te sale ${formatMoney(diff)} más barato que con tarjeta.`
      : `Con tarjeta te saldría ${formatMoney(diff)} más barato (antes de comisiones).`;
  });

  protected readonly ratesLine = computed(() => {
    const table = this.store.rates();
    if (this.store.ratesStatus() === 'loading') return 'Actualizando tasas…';
    if (!table) return 'Sin tasas de mercado';
    const prefix = this.store.ratesStatus() === 'offline' ? 'Sin conexión · tasas' : 'Tasas';
    return `${prefix} ${formatAge(table.fetchedAt, this.store.now())}`;
  });

  constructor() {
    void this.store.load();
    void this.store.refreshRates();
  }

  protected back(): void {
    void this.router.navigate(['/trip']);
  }

  protected register(method: 'cash' | 'card'): void {
    void this.router.navigate(['/trip/expense'], {
      queryParams: { amount: this.amountMinor(), currency: this.code(), method },
    });
  }

  private convertTo(rate: number | null, target: 'base' | 'card'): Money | null {
    const trip = this.store.activeTrip();
    const amount = this.amount();
    if (!trip || !amount || rate === null) return null;
    return convert(amount, rate, target === 'base' ? trip.baseCurrency : trip.cardCurrency);
  }
}
