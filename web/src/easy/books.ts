// The easy app's bookkeeping: vendors and their unpaid bills. Plain functions
// so the money logic is tested without a screen.

import type { Company, LedgerEntry } from "../api/types";

/** What's still owed on a bill: its open part once payments on account have
 *  settled the oldest bills first. Falls back to paid/unpaid for an answer
 *  from a server that doesn't send open_amount yet. */
export function openOf(e: LedgerEntry): number {
  if (e.open_amount != null) return Number(e.open_amount);
  return e.paid_on ? 0 : Number(e.amount);
}

/** Bills with something still owed, oldest first — the order they get paid in. */
export function unpaidBills(entries: LedgerEntry[]): LedgerEntry[] {
  return entries
    .filter((e) => e.type === "charge" && openOf(e) > 0)
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.id - b.id);
}

/** A bill partly settled by payments on account. */
export function partlyPaid(e: LedgerEntry): boolean {
  const open = openOf(e);
  return open > 0 && open < Number(e.amount);
}

/** Money paid to them, newest first. */
export function recentPayments(entries: LedgerEntry[], limit = 10): LedgerEntry[] {
  return entries
    .filter((e) => e.type === "payment")
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.id - a.id)
    .slice(0, limit);
}

/** Suppliers only (we owe them), most owed first, then by name. */
export function vendorsByOwed(companies: Company[]): Company[] {
  return companies
    .filter((c) => c.type === "payable" && c.active)
    .sort((a, b) => Number(b.balance) - Number(a.balance) || a.name.localeCompare(b.name));
}

/** Customers on account (they owe us), most owed first, then by name. */
export function customersByOwed(companies: Company[]): Company[] {
  return companies
    .filter((c) => c.type === "receivable" && c.active)
    .sort((a, b) => Number(b.balance) - Number(a.balance) || a.name.localeCompare(b.name));
}

/** The account's lines, newest first — what a person checks against their paper. */
export function recentEntries(entries: LedgerEntry[], limit = 15): LedgerEntry[] {
  return [...entries]
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.id - a.id)
    .slice(0, limit);
}

/** A money amount typed on a tablet: "12", "12.5", "$12.50". Null when it isn't one. */
export function parseAmount(text: string): string | null {
  const t = text.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n.toFixed(2) : null;
}
