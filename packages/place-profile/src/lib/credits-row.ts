// THE CREDITS ROW'S WORDS (MESITA-6380, Pato: credit a guest holds at a place
// is the strongest reason to come back). Above Reserve · Offers, only with
// spendable credit here: "You have MX$1,150 here" (the server's
// spendable_cents), and, while a bonus is still pending, "+MX$150 bonus ready
// at 21:30" (pending_cents and next_ready_at). The web's CreditsTile and the
// phone's OfferRow both read this; it names catalog keys, the screen says them
// in the guest's language.

import type { PlaceBalance } from "../place-detail";
import type { PlaceProfileCatalogKey } from "../i18n/catalog";
import { moneyLabel } from "./money";

export type CreditsLine = { key: PlaceProfileCatalogKey; values: Record<string, string> };
export type CreditsRow = { here: CreditsLine; bonus: CreditsLine | null; amount: string };

/** null without spendable credit (the row is not drawn). `now` is null before
 *  the screen knows the device's clock (the web's server render): the bonus
 *  line then waits, so the time is never the server's. A time already past,
 *  missing or unreadable says "on its way". The time is the device's 24-hour
 *  clock, "21:30". */
export function creditsRow(balance: PlaceBalance | null | undefined, currency: string, now: number | null): CreditsRow | null {
  const spendable = balance?.spendable_cents ?? 0;
  if (!balance || spendable <= 0) return null;
  const amount = moneyLabel(spendable, currency);
  const here: CreditsLine = { key: "creditsHere", values: { amount } };
  if (balance.pending_cents <= 0 || now === null) return { here, bonus: null, amount };
  const pending = moneyLabel(balance.pending_cents, currency);
  const at = balance.next_ready_at ? new Date(balance.next_ready_at) : null;
  const ms = at ? at.getTime() : Number.NaN;
  if (!at || Number.isNaN(ms) || ms <= now) {
    return { here, bonus: { key: "creditsBonusSoon", values: { amount: pending } }, amount };
  }
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  return { here, bonus: { key: "creditsBonusAt", values: { amount: pending, time } }, amount };
}
