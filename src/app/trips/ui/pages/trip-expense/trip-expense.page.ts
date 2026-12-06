import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Money, parseCurrency, type CurrencyCode } from '@pp/shared/kernel';
import { AmountInput, AppHeader, Chip, GlassSurface } from '@pp/shared/ui';
import { TripsStore } from '../../../application/trips.store';
import { recordExpense, type TripPayment } from '../../../domain/trip';
import { TRIP_CATEGORIES, type TripCategoryKey } from '../../../domain/trip-categories';
import { formatMoney, formatRatePerBase } from '../../components/trip-format';

const SOURCE_TEXT = {
  same: 'Sin conversión',
  cash: 'Con la tasa de tu cambio',
  market: 'Con la tasa de mercado',
  manual: 'Con tu tasa manual',
} as const;

/** Fast expense entry during the trip. Accepts `amount` (minor units), `currency` and `payment` from the calculator. */
@Component({
  selector: 'pp-trip-expense-page',
  imports: [AppHeader, GlassSurface, AmountInput, Chip],
  template: `
    <pp-app-header title="Gasto del viaje" [showBack]="true" (back)="back()" />
    @if (store.activeTrip(); as trip) {
      <div class="flex flex-col gap-4 pb-28">
        <pp-glass-surface class="flex flex-col gap-4 p-4">
          <pp-amount-input [currency]="code()" [(valueMinor)]="amountMinor" [autofocus]="!amount()" />
          <div class="flex flex-wrap justify-center gap-2">
            @for (c of currencies(); track c) {
              <pp-chip [label]="c" [selected]="c === code()" (toggled)="code.set(c)" />
            }
          </div>
          <div class="flex justify-center gap-2">
            <pp-chip label="💵 Efectivo" [selected]="payment() === 'cash'" (toggled)="payment.set('cash')" />
            <pp-chip label="💳 Tarjeta" [selected]="payment() === 'card'" (toggled)="payment.set('card')" />
          </div>
        </pp-glass-surface>

        <pp-glass-surface class="flex flex-col gap-3 p-4">
          <div class="flex flex-wrap gap-2">
            @for (c of categories; track c.key) {
              <pp-chip [label]="c.emoji + ' ' + c.label" [selected]="c.key === category()" (toggled)="category.set(c.key)" />
            }
          </div>
          <input
            class="glass min-h-12 rounded-pill px-4 text-ink outline-none"
            placeholder="¿Qué compraste? (opcional)"
            maxlength="60"
            [value]="what()"
            (input)="what.set($any($event.target).value)"
          />
        </pp-glass-surface>

        @if (preview(); as p) {
          @if (p.ok) {
            <pp-glass-surface class="flex flex-col gap-1 p-4">
              <p class="text-sm text-ink-muted">Equivale a</p>
              <p class="text-2xl font-bold text-ink">{{ money(p.value.base) }}</p>
              <p class="text-sm text-ink-muted">
                {{ sourceText[p.value.rateSource] }}
                @if (p.value.rateSource !== 'same') {
                  · {{ rate(p.value.baseRate, trip.baseCurrency, p.value.amount.currency) }}
                }
              </p>
              @if (p.value.card; as card) {
                <p class="text-sm text-ink">Cargo estimado en tarjeta: ≈ {{ money(card.estimated) }}</p>
              }
            </pp-glass-surface>
          } @else {
            <pp-glass-surface class="flex flex-col gap-2 p-4">
              <p class="text-sm text-danger-text">{{ p.error.message }}</p>
              @if (code() !== trip.baseCurrency) {
                <label class="flex items-center gap-2 text-ink">
                  <span class="shrink-0">1 {{ trip.baseCurrency }} =</span>
                  <input
                    class="glass min-h-11 w-32 rounded-pill px-4 text-ink outline-none"
                    inputmode="decimal"
                    [value]="manualPerBase()"
                    (input)="manualPerBase.set($any($event.target).value)"
                  />
                  <span>{{ code() }}</span>
                </label>
              }
            </pp-glass-surface>
          }
        }

        @if (error(); as message) {
          <p class="text-sm text-danger-text" role="alert">{{ message }}</p>
        }
        <button
          type="button"
          class="min-h-14 rounded-pill bg-cta text-lg font-semibold text-on-cta disabled:opacity-50"
          [disabled]="!canSave() || saving()"
          (click)="save()"
        >
          Guardar gasto
        </button>
      </div>
    } @else {
      <p class="px-1 text-ink-muted">No hay un viaje activo.</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripExpensePage {
  protected readonly store = inject(TripsStore);
  private readonly router = inject(Router);

  /** Query params, bound by the router. */
  readonly amount = input<string>();
  readonly currency = input<string>();
  readonly method = input<string>();

  protected readonly categories = TRIP_CATEGORIES;
  protected readonly sourceText = SOURCE_TEXT;
  protected readonly money = formatMoney;
  protected readonly rate = formatRatePerBase;

  protected readonly currencies = computed(() => {
    const trip = this.store.activeTrip();
    return trip ? [...new Set([trip.destinationCurrency, trip.baseCurrency, trip.cardCurrency])] : [];
  });
  protected readonly code = linkedSignal<CurrencyCode>(() => {
    const fromQuery = parseCurrency(this.currency() ?? '');
    if (fromQuery.ok) return fromQuery.value;
    return this.currencies()[0] ?? ('PEN' as CurrencyCode);
  });
  protected readonly amountMinor = linkedSignal<number | null>(() => {
    const minor = Number(this.amount());
    return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
  });
  protected readonly payment = linkedSignal<TripPayment>(() => (this.method() === 'card' ? 'card' : 'cash'));
  protected readonly category = signal<TripCategoryKey>('food');
  protected readonly what = signal('');
  protected readonly manualPerBase = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly saving = signal(false);

  private readonly manualBaseRate = computed(() => {
    const perBase = Number(this.manualPerBase().replace(',', '.'));
    return Number.isFinite(perBase) && perBase > 0 ? 1 / perBase : null;
  });

  protected readonly preview = computed(() => {
    const trip = this.store.activeTrip();
    const minor = this.amountMinor();
    if (!trip || !minor) return null;
    return recordExpense(
      trip,
      this.store.activeMovements(),
      this.input(minor),
      this.store.market(),
      { id: 'preview', now: this.store.now() },
    );
  });
  protected readonly canSave = computed(() => this.preview()?.ok === true);

  constructor() {
    void this.store.load();
    void this.store.refreshRates();
  }

  protected back(): void {
    void this.router.navigate(['/trip']);
  }

  protected async save(): Promise<void> {
    const minor = this.amountMinor();
    if (!minor) return;
    this.saving.set(true);
    const result = await this.store.recordExpense(this.input(minor));
    this.saving.set(false);
    if (!result.ok) {
      this.error.set(result.error.message);
      return;
    }
    this.back();
  }

  private input(minor: number) {
    return {
      what: this.what() || this.categoryLabel(),
      categoryKey: this.category(),
      amount: Money.fromMinor(minor, this.code()),
      payment: this.payment(),
      occurredAt: this.store.now().toISOString(),
      manualBaseRate: this.manualBaseRate(),
    };
  }

  private categoryLabel(): string {
    return TRIP_CATEGORIES.find((c) => c.key === this.category())?.label ?? 'Gasto';
  }
}
