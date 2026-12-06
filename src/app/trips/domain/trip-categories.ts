/** Fixed trip categories: travel spending is its own world, apart from the everyday catalog. */
export const TRIP_CATEGORIES = [
  { key: 'food', label: 'Comida', emoji: '🍽️' },
  { key: 'transport', label: 'Movilidad', emoji: '🚕' },
  { key: 'shopping', label: 'Compras', emoji: '🛍️' },
  { key: 'groceries', label: 'Supermercado', emoji: '🛒' },
  { key: 'lodging', label: 'Alojamiento', emoji: '🏨' },
  { key: 'tickets', label: 'Pasajes', emoji: '🚌' },
  { key: 'fun', label: 'Paseos', emoji: '🎟️' },
  { key: 'other', label: 'Otros', emoji: '📦' },
] as const;

export type TripCategoryKey = (typeof TRIP_CATEGORIES)[number]['key'];

const KEYS: ReadonlySet<string> = new Set(TRIP_CATEGORIES.map((c) => c.key));

export const isTripCategory = (key: string): key is TripCategoryKey => KEYS.has(key);

export const tripCategory = (key: TripCategoryKey) => TRIP_CATEGORIES.find((c) => c.key === key)!;
