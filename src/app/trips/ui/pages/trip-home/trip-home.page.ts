import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { currency, parseCurrency } from '@pp/shared/kernel';
import { AmountInput, AppHeader, GlassSurface, Icon, ToastService } from '@pp/shared/ui';
import { TripsStore } from '../../../application/trips.store';
import { TripMovementItem } from '../../components/trip-movement-item';
import { formatAge, formatMoney, formatRatePerBase } from '../../components/trip-format';

/** Travel mode home: start a trip, or follow the active one (budget, cash left, card charges, log). */
@Component({
  selector: 'pp-trip-home-page',
  imports: [AppHeader, GlassSurface, AmountInput, Icon, RouterLink, TripMovementItem],
  template: `
    @if (!store.loaded()) {
      <pp-app-header title="Viaje" />
      <p class="px-1 text-ink-muted">Cargando…</p>
    } @else if (store.activeTrip(); as trip) {
      <pp-app-header [title]="trip.name" subtitle="Viaje activo" />
      @if (store.activeSummary(); as s) {
        <div class="flex flex-col gap-4 pb-28">
          <pp-glass-surface class="flex flex-col gap-2 p-4">
            <p class="text-sm text-ink-muted">Gastado en {{ trip.baseCurrency }}</p>
            <p class="text-4xl font-extrabold tracking-tight text-ink">{{ money(s.spent) }}</p>
            <p class="text-sm text-ink-muted">💵 Efectivo {{ money(s.byPayment.cash) }} · 💳 Tarjeta {{ money(s.byPayment.card) }}</p>
            @if (s.budget; as budget) {
              <p class="pt-1 text-sm font-semibold text-ink">Presupuesto de efectivo</p>
              <div class="h-2.5 overflow-hidden rounded-full bg-chip" role="progressbar" [attr.aria-valuenow]="progress()" aria-valuemin="0" aria-valuemax="100">
                <div class="h-full rounded-full" [class]="overBudget() ? 'bg-danger' : 'bg-accent-strong'" [style.width.%]="progress()"></div>
              </div>
              <p class="text-sm" [class]="overBudget() ? 'text-danger-text' : 'text-ink-muted'">
                @if (overBudget()) {
                  Te pasaste por {{ money(negate(s.remaining)) }} de {{ money(budget) }}
                } @else {
                  Te quedan {{ money(s.remaining) }} de {{ money(budget) }}
                }
              </p>
            }
          </pp-glass-surface>

          <div class="grid grid-cols-2 gap-3">
            <pp-glass-surface class="flex flex-col gap-1 p-4">
              <p class="text-sm text-ink-muted">Efectivo {{ trip.destinationCurrency }}</p>
              <p class="text-xl font-bold text-ink" [class.text-danger-text]="s.cashLeft.amountMinor < 0">{{ money(s.cashLeft) }}</p>
              <p class="text-xs text-ink-muted">{{ rate(s.cashRate, trip.baseCurrency, trip.destinationCurrency) }}</p>
            </pp-glass-surface>
            <pp-glass-surface class="flex flex-col gap-1 p-4">
              <p class="text-sm text-ink-muted">Tarjeta {{ trip.cardCurrency }}</p>
              <p class="text-xl font-bold text-ink">{{ money(cardTotal()) }}</p>
              <p class="text-xs text-ink-muted">≈ {{ money(s.byPayment.card) }} · {{ money(s.card.pending) }} por confirmar</p>
            </pp-glass-surface>
          </div>

          <div class="grid grid-cols-3 gap-2">
            <a routerLink="/trip/expense" class="flex min-h-16 flex-col items-center justify-center gap-1 rounded-[1.25rem] bg-cta text-sm font-semibold text-on-cta">
              <pp-icon name="plus" [size]="20" /> Gasto
            </a>
            <a routerLink="/trip/exchange" class="glass flex min-h-16 flex-col items-center justify-center gap-1 text-sm font-semibold text-ink">
              <pp-icon name="swap" [size]="20" /> Cambio
            </a>
            <a routerLink="/trip/calculator" class="glass flex min-h-16 flex-col items-center justify-center gap-1 text-sm font-semibold text-ink">
              <pp-icon name="calculator" [size]="20" /> Calculadora
            </a>
          </div>

          <p class="px-1 text-xs text-ink-muted">
            {{ ratesLine() }}
            <button type="button" class="ml-1 font-semibold text-link" (click)="store.refreshRates(true)">Actualizar</button>
          </p>

          <pp-glass-surface class="flex flex-col px-4 py-1">
            @for (m of store.activeMovements(); track m.id) {
              <pp-trip-movement-item
                [movement]="m"
                [trip]="trip"
                (remove)="remove(trip.id, m.id)"
                (confirmCharge)="confirm(trip.id, m.id, $event)"
              />
            } @empty {
              <p class="py-6 text-center text-ink-muted">
                Registra tu primer cambio de moneda o tu primer gasto.
              </p>
            }
          </pp-glass-surface>

          <div class="flex flex-col gap-2">
            <a [routerLink]="['/trip', trip.id]" class="glass flex min-h-12 items-center justify-center font-semibold text-ink">
              Ver resumen
            </a>
            <button type="button" class="min-h-12 text-sm font-semibold text-danger-text" (click)="finish()">
              Terminar viaje
            </button>
          </div>
        </div>
      }
    } @else {
      <pp-app-header title="Viaje" subtitle="Modo viaje multimoneda" />
      <div class="flex flex-col gap-4 pb-28">
        <pp-glass-surface class="flex flex-col gap-4 p-4">
          <h2 class="text-lg font-bold text-ink">Nuevo viaje</h2>
          <label class="flex flex-col gap-1">
            <span class="text-sm text-ink-muted">Nombre</span>
            <input
              class="glass min-h-12 rounded-pill px-4 text-ink outline-none"
              placeholder="Arica Dic 2026"
              [value]="name()"
              (input)="name.set($any($event.target).value)"
            />
          </label>
          <div class="grid grid-cols-3 gap-2">
            @for (field of currencyFields; track field.key) {
              <label class="flex flex-col gap-1">
                <span class="text-xs text-ink-muted">{{ field.label }}</span>
                <input
                  class="glass min-h-12 rounded-pill px-3 text-center font-semibold uppercase text-ink outline-none"
                  maxlength="3"
                  autocapitalize="characters"
                  [value]="codes()[field.key]"
                  (input)="setCode(field.key, $any($event.target).value)"
                />
              </label>
            }
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-sm text-ink-muted">Presupuesto de efectivo (opcional)</span>
            <pp-amount-input [currency]="baseCode()" [(valueMinor)]="budgetMinor" />
          </div>
          @if (error(); as message) {
            <p class="text-sm text-danger-text" role="alert">{{ message }}</p>
          }
          <button type="button" class="min-h-12 rounded-pill bg-cta font-semibold text-on-cta" (click)="start()">
            Empezar viaje
          </button>
        </pp-glass-surface>

        @if (store.pastTrips().length) {
          <pp-glass-surface class="flex flex-col px-4 py-2">
            <h2 class="py-2 text-lg font-bold text-ink">Viajes anteriores</h2>
            @for (t of store.pastTrips(); track t.id) {
              <a [routerLink]="['/trip', t.id]" class="flex min-h-12 items-center justify-between text-ink">
                {{ t.name }} <pp-icon name="chevron-right" [size]="20" />
              </a>
            }
          </pp-glass-surface>
        }
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripHomePage {
  protected readonly store = inject(TripsStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly money = formatMoney;
  protected readonly rate = formatRatePerBase;

  protected readonly currencyFields = [
    { key: 'base', label: 'Moneda base' },
    { key: 'destination', label: 'Efectivo' },
    { key: 'card', label: 'Tarjeta' },
  ] as const;

  protected readonly name = signal('');
  protected readonly codes = signal({ base: 'PEN', destination: 'CLP', card: 'USD' });
  protected readonly budgetMinor = signal<number | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly baseCode = computed(() => {
    const parsed = parseCurrency(this.codes().base);
    return parsed.ok ? parsed.value : currency('PEN');
  });

  protected readonly progress = computed(() => {
    const s = this.store.activeSummary();
    if (!s?.budget || s.budget.amountMinor <= 0) return 0;
    return Math.min(100, Math.round((s.byPayment.cash.amountMinor / s.budget.amountMinor) * 100));
  });
  protected readonly overBudget = computed(() => (this.store.activeSummary()?.remaining?.amountMinor ?? 0) < 0);
  protected readonly cardTotal = computed(() => {
    const s = this.store.activeSummary();
    if (!s) return null;
    return { ...s.card.pending, amountMinor: s.card.pending.amountMinor + s.card.confirmed.amountMinor };
  });
  protected readonly ratesLine = computed(() => {
    const table = this.store.rates();
    const status = this.store.ratesStatus();
    if (status === 'loading') return 'Actualizando tasas…';
    if (!table) return 'Sin tasas de mercado todavía.';
    const age = formatAge(table.fetchedAt, this.store.now());
    return status === 'offline' ? `Sin conexión: tasas de ${age}.` : `Tasas de mercado ${age}.`;
  });

  constructor() {
    void this.store.load();
    void this.store.refreshRates();
  }

  protected negate<T extends { amountMinor: number }>(money: T | null): T | null {
    return money ? { ...money, amountMinor: -money.amountMinor } : null;
  }

  protected setCode(key: 'base' | 'destination' | 'card', value: string): void {
    this.codes.update((codes) => ({ ...codes, [key]: value.trim().toUpperCase() }));
  }

  protected async start(): Promise<void> {
    const codes = this.codes();
    const result = await this.store.createTrip({
      name: this.name() || 'Mi viaje',
      baseCurrency: codes.base,
      destinationCurrency: codes.destination,
      cardCurrency: codes.card,
      budgetMinor: this.budgetMinor() || null,
    });
    this.error.set(result.ok ? null : result.error.message);
  }

  protected async remove(tripId: string, movementId: string): Promise<void> {
    if (!confirm('¿Borrar este movimiento?')) return;
    await this.store.deleteMovement(tripId, movementId);
  }

  protected async confirm(tripId: string, movementId: string, minor: number): Promise<void> {
    const result = await this.store.confirmCharge(tripId, movementId, minor);
    if (!result.ok) this.toast.show({ message: result.error.message });
  }

  protected async finish(): Promise<void> {
    if (!confirm('¿Terminar el viaje? Podrás reabrirlo desde su resumen.')) return;
    const trip = await this.store.completeActiveTrip();
    if (trip) await this.router.navigate(['/trip', trip.id]);
  }
}
