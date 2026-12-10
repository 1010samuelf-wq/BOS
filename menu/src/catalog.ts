// The menu's filtering and sorting, kept out of the page so it's easy to read
// and check. The site only shows products: to order, customers call.

import type { PublicProduct } from "./api";

export type SortKey = "featured" | "name" | "price-asc" | "price-desc";

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "featured", label: "Featured" },
  { key: "name", label: "Name, A–Z" },
  { key: "price-asc", label: "Price, low to high" },
  { key: "price-desc", label: "Price, high to low" },
];

export interface PriceBand { key: string; label: string; min: number; max: number }

export const PRICE_BANDS: PriceBand[] = [
  { key: "u20", label: "Under $20", min: 0, max: 20 },
  { key: "20-50", label: "$20 – $50", min: 20, max: 50 },
  { key: "50-100", label: "$50 – $100", min: 50, max: 100 },
  { key: "100+", label: "$100 and up", min: 100, max: Infinity },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export interface Filters {
  categories: string[];   // none ticked = all
  bands: string[];        // none ticked = any price
  search: string;
  sort: SortKey;
}

export function applyFilters(products: PublicProduct[], f: Filters): PublicProduct[] {
  const words = fold(f.search).split(/\s+/).filter(Boolean);
  const bands = PRICE_BANDS.filter((b) => f.bands.includes(b.key));
  const out = products.filter((p) => {
    if (f.categories.length && !f.categories.includes(p.category ?? "")) return false;
    const price = Number(p.price);
    if (bands.length && !bands.some((b) => price >= b.min && price < b.max)) return false;
    const hay = fold(`${p.name} ${p.category ?? ""} ${p.description ?? ""}`);
    return words.every((w) => hay.includes(w));
  });
  // "Featured" keeps the server's order: sizes of one product side by side.
  if (f.sort === "name") out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  if (f.sort === "price-asc") out.sort((a, b) => Number(a.price) - Number(b.price));
  if (f.sort === "price-desc") out.sort((a, b) => Number(b.price) - Number(a.price));
  return out;
}

/** "$7.49" — whole dollars without ".00" read cleaner on a menu ("$45"). */
export function money(price: string): string {
  const n = Number(price);
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}
