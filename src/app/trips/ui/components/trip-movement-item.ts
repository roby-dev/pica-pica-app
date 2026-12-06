import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Money, minorExponent } from '@pp/shared/kernel';
import { IconButton, parseAmountToMinor } from '@pp/shared/ui';
import { tripCategory } from '../../domain/trip-categories';
import type { Trip, TripMovement } from '../../domain/trip';
import { formatDelta, formatMoney, formatRatePerBase, formatWhen } from './trip-format';

const SOURCE_LABEL = { same: '', cash: 'tasa de tu cambio', market: 'tasa de mercado', manual: 'tasa manual' } as const;

/** One row of the trip log: an expense with its frozen base value, or a currency exchange. */
@Component({
  selector: 'pp-trip-movement-item',
  imports: [IconButton],
  template: `
    @let m = movement();
    <div class="flex items-start gap-3 py-3">
      <span class="mt-0.5 text-2xl" aria-hidden="true">{{ emoji() }}</span>
      <div class="min-w-0 flex-1">
        @if (m.kind === 'expense') {
          <div class="flex items-baseline justify-between gap-2">
            <p class="truncate font-semibold text-ink">{{ m.what }}</p>
            <p class="shrink-0 font-bold text-ink">{{ money(m.base) }}</p>
          </div>
          <p class="text-sm text-ink-muted">
            {{ m.payment === 'cash' ? 'Efectivo' : 'Tarjeta' }}
            @if (m.amount.currency !== m.base.currency) {
              · {{ money(m.amount) }} · {{ sourceLabel() }}
            }
            · {{ when() }}
          </p>
          @if (m.card; as card) {
            @if (card.confirmed; as charged) {
              <p class="text-sm text-ink">
                Cobrado {{ money(charged) }}
                <span class="text-ink-muted">(estimado {{ money(card.estimated) }}, {{ cardDelta() }})</span>
              </p>
            } @else if (confirming()) {
              <form class="mt-2 flex items-center gap-2" (submit)="$event.preventDefault(); confirm()">
                <input
                  class="glass min-h-11 w-28 rounded-pill px-4 text-ink outline-none"
                  inputmode="decimal"
                  placeholder="{{ card.estimated.currency }}"
                  aria-label="Monto cobrado por el banco"
                  [value]="charged()"
                  (input)="charged.set($any($event.target).value)"
                />
                <button type="submit" class="min-h-11 rounded-pill bg-cta px-4 text-sm font-semibold text-on-cta">
                  Guardar
                </button>
                <button type="button" class="min-h-11 px-2 text-sm text-ink-muted" (click)="confirming.set(false)">
                  Cancelar
                </button>
              </form>
            } @else {
              <button type="button" class="mt-1 text-sm font-semibold text-link" (click)="startConfirm()">
                ≈ {{ money(card.estimated) }} por confirmar · Confirmar cobro
              </button>
            }
          }
        } @else {
          <div class="flex items-baseline justify-between gap-2">
            <p class="truncate font-semibold text-ink">Cambio {{ m.from.currency }} → {{ m.to.currency }}</p>
            <p class="shrink-0 font-bold text-ink">{{ money(m.to) }}</p>
          </div>
          <p class="text-sm text-ink-muted">
            Entregaste {{ money(m.from) }} · {{ exchangeRate() }} · {{ when() }}
            @if (m.note) {
              · {{ m.note }}
            }
          </p>
        }
      </div>
      <pp-icon-button icon="trash" label="Borrar" (pressed)="remove.emit()" />
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class TripMovementItem {
  readonly movement = input.required<TripMovement>();
  readonly trip = input.required<Trip>();

  readonly remove = output<void>();
  readonly confirmCharge = output<number>();

  protected readonly confirming = signal(false);
  protected readonly charged = signal('');
  protected readonly money = formatMoney;

  protected readonly emoji = computed(() => {
    const m = this.movement();
    return m.kind === 'expense' ? tripCategory(m.categoryKey).emoji : '💱';
  });
  protected readonly when = computed(() => formatWhen(this.movement().occurredAt));
  protected readonly sourceLabel = computed(() => {
    const m = this.movement();
    return m.kind === 'expense' ? SOURCE_LABEL[m.rateSource] : '';
  });
  protected readonly exchangeRate = computed(() => {
    const m = this.movement();
    if (m.kind !== 'exchange') return '';
    return formatRatePerBase(Money.toMajor(m.from) / Money.toMajor(m.to), m.from.currency, m.to.currency);
  });
  protected readonly cardDelta = computed(() => {
    const m = this.movement();
    if (m.kind !== 'expense' || !m.card?.confirmed) return '';
    const delta = m.card.confirmed.amountMinor - m.card.estimated.amountMinor;
    return formatDelta(Money.fromMinor(delta, m.card.confirmed.currency));
  });

  protected startConfirm(): void {
    const m = this.movement();
    if (m.kind === 'expense' && m.card) this.charged.set(String(Money.toMajor(m.card.estimated)));
    this.confirming.set(true);
  }

  protected confirm(): void {
    const m = this.movement();
    if (m.kind !== 'expense' || !m.card) return;
    const minor = parseAmountToMinor(this.charged(), minorExponent(m.card.estimated.currency));
    if (minor === null || minor <= 0) return;
    this.confirmCharge.emit(minor);
    this.confirming.set(false);
  }
}
