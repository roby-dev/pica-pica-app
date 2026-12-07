import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { Money } from '@pp/shared/kernel';
import { AppHeader, GlassSurface, ToastService } from '@pp/shared/ui';
import { TripsStore } from '../../../application/trips.store';
import { summarizeTrip } from '../../../domain/trip';
import { tripCategory } from '../../../domain/trip-categories';
import { formatDelta, formatMoney, formatRatePerBase } from '../../components/trip-format';

/** Post-trip analysis: real cost in base currency, by category and payment, and how the card estimates held up. */
@Component({
  selector: 'pp-trip-summary-page',
  imports: [AppHeader, GlassSurface],
  template: `
    @if (trip(); as t) {
      <pp-app-header [title]="t.name" [subtitle]="t.status === 'active' ? 'Resumen (en curso)' : 'Resumen del viaje'" [showBack]="true" (back)="back()" />
      @if (summary(); as s) {
        <div class="flex flex-col gap-4 pb-28">
          <pp-glass-surface class="flex flex-col gap-1 p-4">
            <p class="text-sm text-ink-muted">Costo real total</p>
            <p class="text-4xl font-extrabold tracking-tight text-ink">{{ money(s.spent) }}</p>
            <p class="text-sm text-ink-muted">{{ s.expenseCount }} gastos</p>
            @if (s.budget; as budget) {
              <p class="text-sm" [class]="(s.remaining?.amountMinor ?? 0) < 0 ? 'text-danger-text' : 'text-ink'">
                Presupuesto de efectivo {{ money(budget) }} · {{ budgetLine() }}
              </p>
            }
          </pp-glass-surface>

          <pp-glass-surface class="flex flex-col gap-3 p-4">
            <h2 class="font-bold text-ink">Por categoría</h2>
            @for (c of s.byCategory; track c.key) {
              <div class="flex flex-col gap-1">
                <div class="flex justify-between text-ink">
                  <span>{{ category(c.key).emoji }} {{ category(c.key).label }} <span class="text-ink-muted">· {{ c.count }}</span></span>
                  <span class="font-semibold">{{ money(c.total) }}</span>
                </div>
                <div class="h-2 overflow-hidden rounded-full bg-chip">
                  <div class="h-full rounded-full bg-accent-strong" [style.width.%]="share(c.total)"></div>
                </div>
              </div>
            } @empty {
              <p class="text-ink-muted">Sin gastos todavía.</p>
            }
          </pp-glass-surface>

          <pp-glass-surface class="flex flex-col gap-2 p-4">
            <h2 class="font-bold text-ink">Por medio de pago</h2>
            <div class="flex justify-between text-ink"><span>💵 Efectivo</span><span class="font-semibold">{{ money(s.byPayment.cash) }}</span></div>
            <div class="flex justify-between text-ink"><span>💳 Tarjeta</span><span class="font-semibold">{{ money(s.byPayment.card) }}</span></div>
            <p class="text-sm text-ink-muted">Tasa promedio de tu efectivo: {{ rate(s.cashRate, t.baseCurrency, t.destinationCurrency) }}</p>
            @if (!hasCashFlow()) {
              <p class="text-sm text-ink-muted">Efectivo {{ t.destinationCurrency }} sobrante: {{ money(s.cashLeft) }}</p>
            }
          </pp-glass-surface>

          @if (hasCashFlow()) {
            <pp-glass-surface class="flex flex-col gap-2 p-4">
              <h2 class="font-bold text-ink">Cierre de efectivo</h2>
              <div class="flex justify-between text-ink">
                <span>Cambiado a {{ t.destinationCurrency }}</span>
                <span class="font-semibold">{{ money(s.cashFlow.exchangedIn) }}</span>
              </div>
              @if (s.cashFlow.exchangedOut.amountMinor > 0) {
                <div class="flex justify-between text-ink">
                  <span>Devuelto a {{ t.baseCurrency }}</span>
                  <span class="font-semibold">{{ money(s.cashFlow.exchangedOut) }}</span>
                </div>
                @if (s.cashFlow.exchangeDiff; as diff) {
                  <div class="flex justify-between text-sm text-ink-muted">
                    <span>Diferencia cambiaria</span>
                    <span [class]="diff.amountMinor < 0 ? 'text-danger-text' : 'text-ink'">{{ delta(diff) }}</span>
                  </div>
                }
              }
              <div class="flex justify-between text-sm text-ink-muted">
                <span>Sobrante en {{ t.destinationCurrency }}</span>
                <span class="font-semibold" [class.text-danger-text]="s.cashLeft.amountMinor < 0">{{ money(s.cashLeft) }}</span>
              </div>
            </pp-glass-surface>
          }

          <pp-glass-surface class="flex flex-col gap-2 p-4">
            <h2 class="font-bold text-ink">Tarjeta ({{ t.cardCurrency }})</h2>
            <div class="flex justify-between text-ink"><span>Cobrado (confirmado)</span><span class="font-semibold">{{ money(s.card.confirmed) }}</span></div>
            <div class="flex justify-between text-ink-muted"><span>Estimado de esos cargos</span><span>{{ money(s.card.confirmedEstimate) }}</span></div>
            @if (s.card.confirmed.amountMinor > 0) {
              <p class="text-sm text-ink">El banco cobró {{ cardDelta() }} frente al estimado.</p>
            }
            <div class="flex justify-between text-ink"><span>Por confirmar</span><span class="font-semibold">≈ {{ money(s.card.pending) }}</span></div>
          </pp-glass-surface>

          @if (t.status === 'completed') {
            <button type="button" class="glass min-h-12 font-semibold text-ink" (click)="reopen()">Reabrir viaje</button>
          }
        </div>
      }
    } @else {
      <pp-app-header title="Resumen" [showBack]="true" (back)="back()" />
      <p class="px-1 text-ink-muted">{{ store.loaded() ? 'Viaje no encontrado.' : 'Cargando…' }}</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripSummaryPage {
  protected readonly store = inject(TripsStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  /** Route param. */
  readonly id = input.required<string>();

  protected readonly money = formatMoney;
  protected readonly rate = formatRatePerBase;
  protected readonly delta = formatDelta;
  protected readonly category = tripCategory;

  protected readonly trip = computed(() => (this.store.loaded() ? this.store.tripById(this.id()) : null));
  protected readonly summary = computed(() => {
    const trip = this.trip();
    return trip ? summarizeTrip(trip, this.store.movementsFor(trip.id)) : null;
  });
  protected readonly hasCashFlow = computed(() => {
    const s = this.summary();
    return s
      ? s.cashFlow.exchangedIn.amountMinor > 0 ||
          s.cashFlow.exchangedOut.amountMinor > 0 ||
          s.cashLeft.amountMinor !== 0
      : false;
  });
  protected readonly budgetLine = computed(() => {
    const remaining = this.summary()?.remaining;
    if (!remaining) return '';
    return remaining.amountMinor < 0
      ? `te pasaste ${formatMoney({ ...remaining, amountMinor: -remaining.amountMinor })}`
      : `sobró ${formatMoney(remaining)}`;
  });
  protected readonly cardDelta = computed(() => {
    const card = this.summary()?.card;
    if (!card) return '';
    return formatDelta(Money.fromMinor(card.confirmed.amountMinor - card.confirmedEstimate.amountMinor, card.confirmed.currency));
  });

  constructor() {
    void this.store.load();
    effect(() => {
      if (this.store.loaded() && this.store.tripById(this.id())) void this.store.loadMovements(this.id());
    });
  }

  protected share(total: Money): number {
    const spent = this.summary()?.spent.amountMinor ?? 0;
    return spent > 0 ? Math.round((total.amountMinor / spent) * 100) : 0;
  }

  protected back(): void {
    void this.router.navigate(['/trip']);
  }

  protected async reopen(): Promise<void> {
    const result = await this.store.reopen(this.id());
    if (!result.ok) {
      this.toast.show({ message: result.error.message });
      return;
    }
    this.back();
  }
}
