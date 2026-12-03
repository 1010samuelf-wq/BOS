// The easy app's employee pay: words for a balance, and reading typed hours.
// Plain functions, tested without a screen.

import type { EmployeeAccount } from "../api/types";

/** "We owe $40.00" / "Paid $20.00 ahead" / "Paid up". */
export function owedLabel(a: Pick<EmployeeAccount, "balance">): string {
  const b = Number(a.balance);
  if (b > 0) return `We owe $${a.balance}`;
  if (b < 0) return `Paid $${(-b).toFixed(2)} ahead`;
  return "Paid up";
}

/** Hours typed on a tablet: "6", "7.5", "7,5", "7:30" (= 7.5), "7h30". Null when it isn't one. */
export function parseHours(text: string): string | null {
  const t = text.trim().toLowerCase().replace(",", ".");
  let n: number;
  const hm = /^(\d{1,2})\s*(?::|h)\s*(\d{1,2})?$/.exec(t);
  if (hm) n = Number(hm[1]) + Number(hm[2] ?? 0) / 60;
  else if (/^\d{1,2}(\.\d{1,2})?$/.test(t)) n = Number(t);
  else return null;
  if (!(n > 0) || n > 24) return null;
  return String(Math.round(n * 100) / 100);
}

/** "8.00" -> "8 h", "7.50" -> "7½ h", "0.25" -> "¼ h", otherwise two decimals. */
export function hoursLabel(hours: string): string {
  const n = Number(hours);
  const whole = Math.floor(n);
  const frac = Math.round((n - whole) * 100);
  const part = frac === 0 ? "" : frac === 25 ? "¼" : frac === 50 ? "½" : frac === 75 ? "¾" : null;
  if (part === null) return `${n.toFixed(2)} h`;
  return `${whole > 0 || part === "" ? whole : ""}${part} h`;
}
