/** Guest-facing currency when a place row doesn't stamp one. */
export const DEFAULT_CURRENCY = "MXN";

// ── Amounts a person types and reads (MESITA-3304) ──────────────────────────
// The Pay tab (web-consumer) and the proof page (web-visit) share these, so
// the two screens never disagree on a peso. Typed amounts are read on the
// digits: no float ever touches a cent.

/** "1,234.50" as whole cents, or null (empty, zero, more than two decimals,
 *  anything not a number). */
export function readAmount(text: string): number | null {
  const clean = text.replace(/[,\s]/g, "");
  const m = /^(\d{1,7})(?:\.(\d{0,2}))?$/.exec(clean);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

/** Whole cents as the amount field shows them: "1250" or "1250.50". */
export function amountText(cents: number): string {
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
}

/** The prefix each currency reads with. Dollars are "US$", never a bare
 *  "$", which reads as pesos in Mexico. Any other currency takes the en-US
 *  symbol, which already names it ("CA$", "€"). */
const PREFIX: Record<string, string> = { MXN: "MX$", USD: "US$" };

/** THE ONE MONEY FORMAT (MESITA-5559, Genesis Rule 4): "MX$1,150",
 *  "MX$170.50", "US$29". The currency goes first, a whole amount has no
 *  cents, and an amount with cents shows both. Every amount a guest reads
 *  comes from here, so no screen shows a bare "$". Amounts are whole cents
 *  everywhere: a non-integer here is a bug upstream, so it is rounded to the
 *  cent rather than shown with stray digits. */
export function moneyLabel(cents: number, currency: string): string {
  const code = currency.toUpperCase();
  const c = Math.round(cents);
  // Yen and Chilean pesos have no cents (MESITA-3923).
  const digits = code === "JPY" || code === "CLP" || c % 100 === 0 ? 0 : 2;
  const sign = c < 0 ? "-" : "";
  const amount = Math.abs(c) / 100;
  const fraction = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  try {
    // Own keys only (MESITA-5630): the code can come from outside (Twilio's
    // balance currency), and a plain lookup would find Object.prototype's.
    const prefix = Object.hasOwn(PREFIX, code) ? PREFIX[code] : undefined;
    if (prefix) return `${sign}${prefix}${new Intl.NumberFormat("en-US", fraction).format(amount)}`;
    return `${sign}${new Intl.NumberFormat("en-US", { style: "currency", currency: code, ...fraction }).format(amount)}`;
  } catch {
    return `${sign}${amount.toFixed(digits)} ${code}`;
  }
}

/** The device's local time, 24-hour: "12:04" today, "7 Nov · 12:04" on any
 *  other day. Both apps print "Paid · …" and "Seen · …" with it. */
export function clockTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return hm;
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return `${day} · ${hm}`;
}
