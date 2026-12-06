import { DEFAULT_LOCALE, Money } from '@pp/shared/kernel';

const rateNumber = new Intl.NumberFormat(DEFAULT_LOCALE, { maximumFractionDigits: 2 });
const smallRate = new Intl.NumberFormat(DEFAULT_LOCALE, { maximumSignificantDigits: 4 });

export const formatMoney = (money: Money | null | undefined): string => (money ? Money.format(money) : '—');

/** "1 PEN = 285.71 CLP" from base units per unit of `other` (how rates are stored). */
export function formatRatePerBase(basePerOther: number | null, base: string, other: string): string {
  if (!basePerOther || !Number.isFinite(basePerOther)) return '—';
  const perBase = 1 / basePerOther;
  const shown = perBase >= 1 ? rateNumber.format(perBase) : smallRate.format(perBase);
  return `1 ${base} = ${shown} ${other}`;
}

/** "hace 5 min", "hace 3 h", "hace 2 d". */
export function formatAge(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60000));
  if (minutes < 1) return 'recién';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `hace ${hours} h`;
  return `hace ${Math.round(hours / 24)} d`;
}

const dayTime = new Intl.DateTimeFormat(DEFAULT_LOCALE, {
  weekday: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatWhen = (iso: string): string => dayTime.format(new Date(iso));

/** Signed difference "+US$ 0.43" / "-US$ 0.10". */
export function formatDelta(delta: Money): string {
  const sign = delta.amountMinor > 0 ? '+' : delta.amountMinor < 0 ? '−' : '';
  return `${sign}${Money.format({ ...delta, amountMinor: Math.abs(delta.amountMinor) })}`;
}
