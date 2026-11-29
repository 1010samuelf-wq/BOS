// The editable product list in Settings → Products, kept as plain functions so
// it can be tested without rendering.

import type { ProductListChange, ProductListRow } from "../api/types";

/** Edits are kept per list in this browser, so names can be worked on over a
 *  few sittings. Storage can be missing or full (private mode, a locked-down
 *  tablet) — then the screen just works without remembering. */
const key = (list: string) => `bos.productListDraft.${list}`;

export function loadDraft(list: string): ProductListRow[] | null {
  try {
    const raw = localStorage.getItem(key(list));
    const rows = raw ? (JSON.parse(raw) as ProductListRow[]) : null;
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

export function saveDraft(list: string, rows: ProductListRow[]): void {
  try {
    localStorage.setItem(key(list), JSON.stringify(rows));
  } catch {
    /* not remembered; nothing else depends on it */
  }
}

export function clearDraft(list: string): void {
  try {
    localStorage.removeItem(key(list));
  } catch {
    /* ignore */
  }
}

/** The rows to show: the server's list (only what isn't in the catalog yet),
 *  with this browser's edits laid over it row by row, matched on the baker's
 *  name. The list shrinks as rows are saved — here or on another device — so
 *  matching by position would put edited names on the wrong items. */
export function startingRows(base: ProductListRow[], draft: ProductListRow[] | null): ProductListRow[] {
  if (!draft) return base;
  const edits = new Map(draft.map((d) => [d.baker_name, d]));
  return base.map((b) => {
    const d = edits.get(b.baker_name);
    return d
      ? { ...b, name: d.name, price: d.price, include: d.include, description: d.description ?? b.description }
      : b;
  });
}

/** Edits are compared against what the list suggests for each row. */
function suggestionFor(base: ProductListRow[], row: ProductListRow): ProductListRow | undefined {
  return base.find((b) => b.baker_name === row.baker_name);
}

/** How many rows the person has changed from the list as shipped. */
export function editedCount(base: ProductListRow[], rows: ProductListRow[]): number {
  return rows.filter((r) => {
    const b = suggestionFor(base, r);
    return (
      b &&
      (r.name !== b.name ||
        r.price !== b.price ||
        r.include !== b.include ||
        (r.description ?? "") !== (b.description ?? ""))
    );
  }).length;
}

export interface ListSummary {
  add: number;
  update: number;
  unchanged: number;
  skip: number;
  excluded: number;
  /** What Save would actually write. */
  writes: number;
}

export function summarize(changes: ProductListChange[]): ListSummary {
  const s = { add: 0, update: 0, unchanged: 0, skip: 0, excluded: 0, writes: 0 };
  for (const c of changes) s[c.action] += 1;
  s.writes = s.add + s.update;
  return s;
}

/** The rows still to do after a save: everything except what is now a product
 *  (added, renamed, or already there). Unticked rows and ones that couldn't be
 *  saved stay, with their typing. */
export function leftAfterSave(rows: ProductListRow[], changes: ProductListChange[]): ProductListRow[] {
  return rows.filter((_, i) => {
    const action = changes[i]?.action;
    return action !== "add" && action !== "update" && action !== "unchanged";
  });
}

/** "products_2026-11" → "November 2026". Anything else is shown as it is. */
export function listLabel(name: string): string {
  const m = /^products_(\d{4})-(\d{2})$/.exec(name);
  if (!m) return name;
  const month = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
  return `${month} ${m[1]}`;
}

/** What's wrong with one row before it's sent, in words, or null. The server
 *  checks again; this just answers straight away on a tablet. */
export function rowProblem(row: ProductListRow): string | null {
  if (!row.name.trim()) return "Type a name.";
  if (!/^\$?\s*\d+(\.\d{1,2})?$/.test(row.price.trim())) return "Type the price, like 45 or 4.50.";
  return null;
}

/** The outcome of saving a single row: saved (added, updated or already
 *  right — all of which take it off the list) or why it wasn't. */
export function oneSaved(change: ProductListChange | undefined): { ok: true } | { ok: false; reason: string } {
  if (!change) return { ok: false, reason: "Nothing came back. Try again." };
  if (change.action === "add" || change.action === "update" || change.action === "unchanged") return { ok: true };
  return { ok: false, reason: change.reason || "Couldn't save this one." };
}
