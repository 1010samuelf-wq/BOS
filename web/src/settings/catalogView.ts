// Search and sort for the Settings catalog. Plain functions so they can be
// tested without rendering the page.

import type { Product } from "../api/types";

export type CatalogSort = "name" | "category";

export interface CatalogGroup {
  /** null when sorted A–Z (one flat list), or for products with no category. */
  category: string | null;
  products: Product[];
}

/** Lower-cased, accents and extra spaces dropped: "Crème  brûlée" → "creme brulee". */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// ---- sizes of one product side by side, smallest first -------------------
// The same rules as app/services/product_names.py (the order screens, the
// tablet and the website get the server's order); keep the two in step.
const WORD_SIZES: Record<string, number> = {
  small: 1, sm: 1, medium: 2, med: 2, regular: 2, large: 3, lg: 3, xl: 4, "extra large": 4, family: 5,
};
const INCH = /(\d+(?:\.\d+)?)\s*(?:"|''|-?\s*inch(?:es)?\b|-?\s*in\b|cm\b)/;
const COUNT = /\b(\d+)\s*(?:pc|pcs|piece|pieces|pack|ct)\b/;
const DOZEN = /\b(half\s+dozen|dozen)\b/;
const WORDS = new RegExp(
  "\\b(" + Object.keys(WORD_SIZES).sort((a, b) => b.length - a.length).join("|") + ")\\b",
);

/** [the name without its size, the size as a number (0 when none)]. */
export function sizeParts(name: string): [string, number] {
  let text = (name ?? "").toLowerCase().replace(/[\u201c\u201d\u2033]/g, '"');
  let size = 0;
  const cut = (m: RegExpExecArray) => { text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length); };
  let m = INCH.exec(text);
  if (m) { size = Number(m[1]); cut(m); }
  else if ((m = COUNT.exec(text) ?? DOZEN.exec(text))) {
    size = m[0].startsWith("half") ? 6 : m[0].includes("dozen") ? 12 : Number(m[1]);
    cut(m);
  } else if ((m = WORDS.exec(text))) { size = WORD_SIZES[m[1]]; cut(m); }
  text = text.replace(/\(\s*\)/g, " ").replace(/[^\w\s&'-]/g, " ").replace(/\s+/g, " ").trim().replace(/^-+|-+$/g, "").trim();
  return [text, size];
}

/** A–Z by the name without its size, then smallest size first. */
export function byNameAndSize(a: { name: string }, b: { name: string }): number {
  const [ab, as] = sizeParts(a.name);
  const [bb, bs] = sizeParts(b.name);
  return ab.localeCompare(bb, undefined, { sensitivity: "base", numeric: true }) || as - bs
    || a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
}

const byName = byNameAndSize;

/** Every word typed has to appear in the name or the category, in any order,
 *  so "choc cake" finds "Chocolate Layer Cake". */
export function matchesSearch(p: Product, query: string): boolean {
  const words = fold(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold(`${p.name} ${p.category ?? ""}`);
  return words.every((w) => hay.includes(w));
}

/** The catalog as shown: filtered by the search, then either one A–Z list or
 *  one group per category (A–Z, uncategorised last), each A–Z inside. */
export function catalogView(products: Product[], query: string, sort: CatalogSort): CatalogGroup[] {
  const found = products.filter((p) => matchesSearch(p, query));
  if (sort === "name") return found.length ? [{ category: null, products: [...found].sort(byName) }] : [];

  const groups = new Map<string, Product[]>();
  const none: Product[] = [];
  for (const p of found) {
    const c = p.category?.trim();
    if (!c) none.push(p);
    else groups.set(c, [...(groups.get(c) ?? []), p]);
  }
  const named = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map(([category, ps]) => ({ category, products: ps.sort(byName) }));
  return none.length ? [...named, { category: null, products: none.sort(byName) }] : named;
}
