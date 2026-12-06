// The money decisions on Offers (MESITA-6029), out of the panel so the money
// guards test them, not the panel's source text.
//
// A SWITCH SAVES AT ONCE (business-payment-set, one key a call, MESITA-5134):
// a refusal (a code from the server) leaves the switch where it was and shows
// the server's sentence; an unknown outcome (no answer, or 500 `internal`)
// never turns it back by assumption: the page reads what the server holds and
// sends the call once more at most.
//
// TEST MODE (MESITA-3303): while Stripe is in test mode the page wears the one
// TestBand, so an owner never reads a test sale as money.

import { moneyState } from "@mesita/place-profile";
import type { PaymentSettings, PlacePayments } from "@/lib/business-api";

/** A failed call as attempt() and the Result-style doors answer it. */
export type Failed = { ok: false; error: string; code?: string | null };

/** A refusal is the server's answer (it holds a code); no code, or 500
 *  `internal`, leaves the outcome unknown. */
export const refused = (r: { code?: string | null }): boolean => !!r.code && r.code !== "internal";

/** How a switch's save ended: the settings the server saved, the server's
 *  read showing the switch already where it was asked to be, or the sentence
 *  to show. */
export type SwitchOutcome = { ok: true; settings: PaymentSettings } | { ok: true; settings: null } | { ok: false; error: string };

/**
 * Saves one switch: `save` is the one-key call, `read` the page's refetch
 * (what the server holds now, or null when it did not answer). At most two
 * calls to `save`, and only after a read that shows the switch not yet there.
 */
export async function saveSwitch(
  key: string,
  enabled: boolean,
  save: () => Promise<{ ok: true; data: PaymentSettings } | Failed>,
  read: () => Promise<Pick<PlacePayments, "settings"> | null>,
): Promise<SwitchOutcome> {
  for (let tries = 0; tries < 2; tries++) {
    const r = await save();
    if (r.ok) return { ok: true, settings: r.data };
    // The server said no: the switch stays where it was.
    if (refused(r)) return { ok: false, error: r.error };
    // Unknown: show what the server holds, never a guess; one retry.
    const now = await read();
    if (now && (now.settings as Record<string, unknown>)[key] === enabled) return { ok: true, settings: null };
    if (tries === 1 || !now) return { ok: false, error: r.error };
  }
  return { ok: false, error: "" };
}

/** After a Received tap (business-guest-cash-receive): drop the row, or say
 *  why not. `amount_changed` reads the list again so the new amount shows
 *  (MESITA-6029: "Refresh this list" with no way to). */
export function afterReceive(r: { ok: true } | Failed): { drop: boolean; refetch: boolean; error: "amount_changed" | string | null } {
  if (r.ok) return { drop: true, refetch: false, error: null };
  if (r.code === "amount_changed") return { drop: false, refetch: true, error: "amount_changed" };
  return { drop: false, refetch: false, error: r.error };
}

/** Whether Offers wears the TestBand: the server's `test_mode`, nothing else. */
export const offersTestBand = (p: Pick<PlacePayments, "test_mode">): boolean => p.test_mode === true;

/** Which switched-on vouchers are for sale, by the shared money rule the
 *  server sells by, read from what is saved. */
export function offersSaleState(settings: PaymentSettings, account: Pick<PlacePayments["account"], "charges_enabled">) {
  return moneyState(settings, { charges_enabled: account.charges_enabled }, null);
}
