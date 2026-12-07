// The waiter's keypad (MESITA-4871): amounts are typed on keys drawn in the
// page, as in the guest app; the phone keyboard never opens.

import { readAmount } from "@mesita/place-profile/lib/money";

export type Key = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "back";

/** The server's ceiling: 100,000.00 a bill or a tip. */
const MAX_CENTS = 10_000_000;

/** The amount text after one key: always "" or what readAmount accepts. */
export function pressAmount(text: string, key: Key): string {
  if (key === "back") return text.slice(0, -1);
  const dot = text.indexOf(".");
  if (key === ".") return dot >= 0 ? text : text === "" ? "0." : `${text}.`;
  if (dot >= 0 && text.length - dot > 2) return text;
  const next = text === "0" ? key : text + key;
  return Number(next) * 100 > MAX_CENTS ? text : next;
}

/** Nothing or zero typed is no tip. */
export const tipOf = (text: string): number => readAmount(text) ?? 0;

/** A percent of the bill, rounded to the cent. */
export const percentTip = (billCents: number | null, pct: number): number => Math.round(((billCents ?? 0) * pct) / 100);

/** A picked percent follows the bill; a typed tip stays as typed. */
export const tipFor = (billCents: number | null, pct: number | null, text: string): number =>
  pct === null ? tipOf(text) : percentTip(billCents, pct);

/** A typed amount as it reads: "1,250.5" and the cents not typed yet. */
export function amountParts(text: string): { typed: string; ghost: string } {
  if (text === "") return { typed: "", ghost: "0.00" };
  const [whole, dec] = text.split(".");
  return {
    typed: whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (dec === undefined ? "" : `.${dec}`),
    ghost: dec === undefined ? ".00" : "00".slice(dec.length),
  };
}

/** The waiter's code (MESITA-5773): exactly this many digits, the server's
 *  WAITER_CODE_DIGITS. */
export const CODE_DIGITS = 4;

/** The code after one key: digits only, never more than CODE_DIGITS; the dot
 *  types nothing. Full is when it is sent. */
export function pressCode(text: string, key: Key): string {
  if (key === "back") return text.slice(0, -1);
  if (key === "." || text.length >= CODE_DIGITS) return text;
  return text + key;
}

/** The pad after one key, with the send at the last digit (MESITA-5938).
 *  `send` answers whether the code went out: a code the page could not take
 *  (another call in flight) clears the pad, so it never sticks full with
 *  nothing sent and every digit after it dead. */
export function padAfter(text: string, key: Key, send: (code: string) => boolean): string {
  const next = pressCode(text, key);
  if (next.length !== CODE_DIGITS || next === text) return next;
  return send(next) ? next : "";
}
