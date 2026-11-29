// The easy app's photo inbox: which products to offer for a photo, and which
// photo comes next. Plain functions, tested without a screen.

import type { InboxPhoto, Product } from "../api/types";
import { matchesSearch } from "../settings/catalogView";
import { MAX_PHOTOS_PER_PRODUCT } from "../settings/photoInbox";

/** "nophoto" (the usual job), "all", or a category name. */
export type MatchFilter = string;
export const NO_PHOTO = "\u0000no-photo";
export const ALL = "\u0000all";

export const isFull = (p: Product) => p.photos.length >= MAX_PHOTOS_PER_PRODUCT;

/** The products to pick from: filtered and searched, products with no photo
 *  first (they're what's being sorted for), then by name. A full gallery stays
 *  in the list but can't be picked — the screen greys it out. */
export function matchList(products: Product[], filter: MatchFilter, search: string): Product[] {
  return products
    .filter((p) =>
      filter === NO_PHOTO ? p.photos.length === 0 && !p.photo_url
        : filter === ALL ? true
        : (p.category ?? "Other") === filter,
    )
    .filter((p) => matchesSearch(p, search))
    .sort((a, b) => {
      const ah = a.photos.length > 0 || !!a.photo_url ? 1 : 0;
      const bh = b.photos.length > 0 || !!b.photo_url ? 1 : 0;
      return ah - bh || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });
}

/** How many products still have no photo at all. */
export function withoutPhoto(products: Product[]): number {
  return products.filter((p) => p.photos.length === 0 && !p.photo_url).length;
}

/** After a photo is matched or thrown away: the one after it in the list,
 *  else the one before, else null (the inbox is empty). */
export function nextPhoto(photos: InboxPhoto[], doneId: number): InboxPhoto | null {
  const i = photos.findIndex((p) => p.id === doneId);
  const rest = photos.filter((p) => p.id !== doneId);
  if (rest.length === 0) return null;
  if (i < 0) return rest[0];
  return rest[Math.min(i, rest.length - 1)];
}
