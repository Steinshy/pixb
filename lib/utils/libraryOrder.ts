import type { LibraryOrder } from '@/types/library';

export const DATE_ORDERS = ['newest', 'oldest'] as const;
export const LIBRARY_ORDERS = [...DATE_ORDERS, 'added'] as const;
export const COLLECTION_ORDERS = ['custom', ...DATE_ORDERS] as const;

// The order chosen last on this device. A cookie, so the server can send the files in it straight
// away. The library and the favorites each keep their own; a collection opens in its own order.
export const orderCookie = (favorites: boolean) =>
  favorites ? 'pixb_favorites_order' : 'pixb_library_order';

/** A remembered order, or null when there is none that this list offers. */
export function rememberedOrder(favorites: boolean, value?: string): LibraryOrder | null {
  return (favorites ? DATE_ORDERS : LIBRARY_ORDERS).find((order) => order === value) ?? null;
}

export function readOrder(favorites: boolean): LibraryOrder | null {
  const prefix = `${orderCookie(favorites)}=`;
  const saved = document.cookie.split(/;\s*/).find((cookie) => cookie.startsWith(prefix));
  return rememberedOrder(favorites, saved?.slice(prefix.length));
}

export function saveOrder(favorites: boolean, order: LibraryOrder) {
  document.cookie = `${orderCookie(favorites)}=${order};path=/;max-age=31536000;SameSite=Lax`;
}
