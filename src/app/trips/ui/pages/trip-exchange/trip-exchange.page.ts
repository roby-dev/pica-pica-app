import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Money, type CurrencyCode } from '@pp/shared/kernel';
import { AmountInput, AppHeader, Chip, GlassSurface } from '@pp/shared/ui';
import { TripsStore } from '../../../application/trips.store';
import { formatRatePerBase } from '../../components/trip-format';

/** Currency exchange (casa de cambio): moves cash between wallets and records the rate you actually got. */
@Component({
  selector: 'pp-trip-exchange-page',
  imports: [AppHeader, GlassSurface, AmountInput, Chip],
  template: `
    <pp-app-header title="Cambio de moneda" subtitle="No cuenta como gasto" [showBack]="true" (back)="back()" />
    @if (store.activeTrip()) {
      <div class="flex flex-col gap-4 pb-28">
        <pp-glass-surface class="flex flex-col gap-3 p-4">
          <p class="text-sm text-ink-muted">Entregué</p>
          <pp-amount-input [currency]="fromCode()" [(valueMinor)]="fromMinor" [autofocus]="true" />
          <div class="flex flex-wrap justify-center gap-2">
            @for (c of currencies(); track c) {
              <pp-chip [label]="c" [selected]="c === fromCode()" (toggled)="pickFrom(c)" />
            }
          </div>
        </pp-glass-surface>

        <pp-glass-surface class="flex flex-col gap-3 p-4">
          <p class="text-sm text-ink-muted">Recibí</p>
          <pp-amount-input [currency]="toCode()" [(valueMinor)]="toMinor" />
          <div class="flex flex-wrap justify-center gap-2">
            @for (c of currencies(); track c) {
              <pp-chip [label]="c" [selected]="c === toCode()" (toggled)="pickTo(c)" />
            }
          </div>
        </pp-glass-surface>

        <pp-glass-surface class="flex flex-col gap-1 p-4">
          <p class="text-sm text-ink-muted">Tu tasa</p>
          <p class="text-xl font-bold text-ink">{{ yourRate() }}</p>
          <p class="text-sm text-ink-muted">Mercado: {{ marketRate() }}</p>
          @if (comparison(); as text) {
            <p class="text-sm text-ink">{{ text }}</p>
          }
        </pp-glass-surface>

        <input
          class="glass min-h-12 rounded-pill px-4 text-ink outline-none"
          placeholder="Dónde cambiaste (opcional)"
          maxlength="60"
          [value]="note()"
          (input)="note.set($any($event.target).value)"
        />

        @if (error(); as message) {
          <p class="text-sm text-danger-text" role="alert">{{ message }}</p>
        }
        <button
          type="button"
          class="min-h-14 rounded-pill bg-cta text-lg font-semibold text-on-cta disabled:opacity-50"
          [disabled]="!fromMinor() || !toMinor() || saving()"
          (click)="save()"
        >
          Guardar cambio
        </button>
      </div>
    } @else {
      <p class="px-1 text-ink-muted">No hay un viaje activo.</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripExchangePage {
  protected readonly store = inject(TripsStore);
  private readonly router = inject(Router);

  protected readonly currencies = computed(() => {
    const trip = this.store.activeTrip();
    return trip ? [...new Set([trip.baseCurrency, trip.destinationCurrency, trip.cardCurrency])] : [];
  });
  protected readonly fromCode = linkedSignal<CurrencyCode>(
    () => this.store.activeTrip()?.baseCurrency ?? ('PEN' as CurrencyCode),
  );
  protected readonly toCode = linkedSignal<CurrencyCode>(
    () => this.store.activeTrip()?.destinationCurrency ?? ('CLP' as CurrencyCode),
  );
  protected readonly fromMinor = signal<number | null>(null);
  protected readonly toMinor = signal<number | null>(null);
  protected readonly note = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly saving = signal(false);

  /** From-units per to-unit, the way rates are stored. */
  private readonly yourRateValue = computed(() => {
    const from = this.fromMinor();
    const to = this.toMinor();
    if (!from || !to) return null;
    return Money.toMajor(Money.fromMinor(from, this.fromCode())) / Money.toMajor(Money.fromMinor(to, this.toCode()));
  });
  private readonly marketRateValue = computed(() => this.store.market()(this.toCode(), this.fromCode()));

  protected readonly yourRate = computed(() => formatRatePerBase(this.yourRateValue(), this.fromCode(), this.toCode()));
  protected readonly marketRate = computed(() =>
    formatRatePerBase(this.marketRateValue(), this.fromCode(), this.toCode()),
  );
  /** How much worse (or better) than the market this exchange was. */
  protected readonly comparison = computed(() => {
    const yours = this.yourRateValue();
    const market = this.marketRateValue();
    if (!yours || !market) return null;
    const diff = (market / yours - 1) * 100;
    if (Math.abs(diff) < 0.1) return 'Igual que el mercado.';
    return diff < 0
      ? `Recibiste ${Math.abs(diff).toFixed(1)}% menos que a tasa de mercado.`
      : `Recibiste ${diff.toFixed(1)}% más que a tasa de mercado.`;
  });

  constructor() {
    void this.store.load();
    void this.store.refreshRates();
  }

  protected pickFrom(code: CurrencyCode): void {
    if (code === this.toCode()) this.toCode.set(this.fromCode());
    this.fromCode.set(code);
  }

  protected pickTo(code: CurrencyCode): void {
    if (code === this.fromCode()) this.fromCode.set(this.toCode());
    this.toCode.set(code);
  }

  protected back(): void {
    void this.router.navigate(['/trip']);
  }

  protected async save(): Promise<void> {
    const from = this.fromMinor();
    const to = this.toMinor();
    if (!from || !to) return;
    this.saving.set(true);
    const result = await this.store.recordExchange({
      from: Money.fromMinor(from, this.fromCode()),
      to: Money.fromMinor(to, this.toCode()),
      note: this.note() || null,
      occurredAt: this.store.now().toISOString(),
    });
    this.saving.set(false);
    if (!result.ok) {
      this.error.set(result.error.message);
      return;
    }
    this.back();
  }
}
