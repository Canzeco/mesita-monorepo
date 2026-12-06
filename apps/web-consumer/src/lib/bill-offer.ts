// PREPAY INSIDE PAY BILL (Pato, 2026-11-28, MESITA-5145): the pure half of the
// Payment view's one optional box. No React, no network: the words, the error
// lines, the Pay button's label, once-per-bill and the processing lock, so the
// tests read them bare. The pick, its one retry and the buy's UUIDv5 request id
// are the shared rule (supabase/supabase/functions/_shared/bills/bill-offer.ts,
// copied into the package by sync-shared); the phone's twin of this module is
// apps/mobile-consumer/src/features/pay/bill-offer.ts.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import { bonusWaitSec } from "@mesita/place-profile/lib/offers";
import { say } from "@/i18n/say";
import type { BillOffer } from "@mesita/place-profile";

export { billOfferRequestId, pickBillOffer, retryBillOffer, type BillOffer, type BillOfferKey } from "@mesita/place-profile";

/** The bill before tip minus the credit the quote already applies. */
export function billLeftCents(bill: { bill_cents: number | null; quote: { credit_cents: number } | null }): number {
  return Math.max(0, (bill.bill_cents ?? 0) - (bill.quote?.credit_cents ?? 0));
}

/** "The bonus lands in 3 hours.": bonusWaitWords' rule, in the guest's language. */
function bonusWhenLine(sec: number | null | undefined, lng?: string): string {
  const s = bonusWaitSec(sec);
  if (s === 0) return say("pay.offer.bonusNow", undefined, lng);
  if (s % 3600 === 0) return say("pay.offer.bonusHours", { count: s / 3600 }, lng);
  return say("pay.offer.bonusMinutes", { count: Math.round(s / 60) }, lng);
}

/** The box's three rows, its button and its bought row (Design decisions).
 *  The rows read in the guest's language (pay.offer.*, MESITA-5821), `lng`
 *  the screen's (MESITA-5937); the button stays English. */
export function billOfferWords(offer: BillOffer, currency: string, place: string, lng?: string) {
  const price = moneyLabel(offer.price_cents, currency);
  const part = moneyLabel(offer.to_bill_cents, currency);
  return {
    heading: say("pay.offer.heading", { price }, lng),
    pays: say("pay.offer.pays", { amount: part }, lng),
    stays: say("pay.offer.stays", { left: moneyLabel(offer.left_cents, currency), bonus: moneyLabel(offer.bonus_cents, currency), place }, lng),
    bonusWhen: bonusWhenLine(offer.bonus_after_sec, lng),
    button: `Buy Credits ${price}`,
  };
}

/** "✓ Credits bought · MX$500 applied to this bill". */
export function boughtWords(partCents: number, currency: string, lng?: string): string {
  return say("pay.offer.bought", { amount: moneyLabel(partCents, currency) }, lng);
}

export type BillOfferError = "place_cap" | "welcome_first" | "price_changed" | "declined" | "expired" | "credited" | "bill_expired" | "daily_limit";

/** The one-line reasons, verbatim from the plan's Design decisions. */
export function billOfferErrorLine(error: BillOfferError, newPrice?: string | null, lng?: string): string {
  switch (error) {
    case "place_cap":
      return say("pay.offer.placeCap", undefined, lng);
    case "welcome_first":
      return say("pay.offer.welcomeFirst", undefined, lng);
    case "price_changed":
      return newPrice ? say("pay.offer.priceChangedTo", { price: newPrice }, lng) : say("pay.offer.priceChanged", undefined, lng);
    case "declined":
      return say("pay.offer.declined", undefined, lng);
    case "expired":
      return say("pay.offer.expired", undefined, lng);
    case "credited":
      return say("pay.offer.credited", undefined, lng);
    case "bill_expired":
      return say("pay.offer.billExpired", undefined, lng);
    // MESITA-5760: the guest's credit purchases reached the limit (the box
    // says when it opens again from retry_at, MESITA-5896).
    case "daily_limit":
      return say("pay.offer.dailyLimit", undefined, lng);
  }
}

/** The buy door's refusals and the status door's ends, as the box's errors. */
export function errorOfCode(code: string | null | undefined): BillOfferError {
  if (code === "place_cap" || code === "welcome_first" || code === "price_changed" || code === "expired" || code === "daily_limit") return code;
  return "declined";
}

/** A `price_changed` refusal's new price, when the body names one. */
export function newPriceOf(body: Record<string, unknown> | null | undefined): number | null {
  if (!body) return null;
  if (typeof body.price_cents === "number") return body.price_cents;
  const lines = body.lines;
  if (Array.isArray(lines) && lines[0] && typeof (lines[0] as { price_cents?: unknown }).price_cents === "number") {
    return (lines[0] as { price_cents: number }).price_cents;
  }
  return null;
}

/** How often a bill Prepay buy whose answer was lost is sent again, under
 *  the same request id, before the box says it could not confirm (MESITA-5993). */
export const BUY_REPLAYS = 3;
export const BUY_REPLAY_WAIT_MS = 2_000;

/** The bill Prepay's buy, sent again with the same request id while its
 *  answer is lost (no answer, a 5xx, in_progress: the phone's twin is
 *  buyUntilAnswered in apps/mobile-consumer/src/features/pay/bill-offer.ts).
 *  `answer` when the server answered with a purchase, `refused` with its
 *  refusal, `lost` when every try lost its answer: never a decline, since
 *  the purchase may exist. The server never charges one id twice. */
export async function buyUntilAnswered<T>(o: {
  send: () => Promise<T>;
  lost: (err: unknown) => boolean;
  tries?: number;
  waitMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ end: "answer"; answer: T } | { end: "refused"; err: unknown } | { end: "lost"; err: unknown }> {
  const tries = o.tries ?? BUY_REPLAYS;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last: unknown = null;
  for (let n = 0; n < tries; n += 1) {
    if (n > 0) await sleep(o.waitMs ?? BUY_REPLAY_WAIT_MS);
    try {
      return { end: "answer", answer: await o.send() };
    } catch (err) {
      if (!o.lost(err)) return { end: "refused", err };
      last = err;
    }
  }
  return { end: "lost", err: last };
}

/** "Pay by card instead" wakes 60 seconds into a purchase. */
export const CARD_INSTEAD_AFTER_MS = 60_000;
/** The purchase's status is read this often while it processes, ONLY when
 *  the guest's Realtime channel is not joined (the flag off, the socket
 *  away). Joined, the screen waits for the `purchase` event and reads once
 *  (MESITA-5803). The money guard pins this number to BILL_POLL_SECONDS
 *  (config-section-money.test.ts, MESITA-5614), so it does not move here. */
export const POLL_MS = 5_000;
/** While the channel IS joined, the purchase is still read this often
 *  (MESITA-5891): joined is not proof that events arrive (the database drops
 *  an event when realtime.messages has no partition for today), and a guest
 *  waiting on a Prepay must never wait forever. */
export const LIVE_SAFETY_POLL_MS = 15_000;

/** The Payment view's one filled button while the box matters: "Your credit
 *  purchase is processing" (card pay locked), then after the purchase
 *  "Confirm" when nothing is left, else "Pay {what is left, the tip at least}". Null: the screen keeps its
 *  own label. */
export function payLabel(state: { processing: boolean; bought: boolean; owedCents: number; currency: string }, lng?: string): string | null {
  // The sentence reads in the guest's language (MESITA-5954); Confirm and
  // Pay are buttons and stay English.
  if (state.processing) return say("pay.offer.processing", undefined, lng);
  if (!state.bought) return null;
  return state.owedCents === 0 ? "Confirm" : `Pay ${moneyLabel(state.owedCents, state.currency)}`;
}

// ── Once per bill, and the guest-and-place processing lock ───────────────────

const shownBills = new Set<string>();

/** True the first time a bill's box shows in this tab: `pay_bill_offer_shown`
 *  goes once per bill id, never again on a re-render or re-quote. */
export function firstShow(billId: string): boolean {
  if (shownBills.has(billId)) return false;
  shownBills.add(billId);
  return true;
}

// WHOSE ENTRY (MESITA-6057). The kept pay QR (PayCodeScreen) and the
// Prepay lock below live in this tab's sessionStorage, which outlives a
// sign-out and a sign-in as someone else: the next guest in the tab was
// shown the last one's QR, and their card pay locked on the last one's
// Prepay. Every entry now carries the signed-in guest's id and is read only
// by that guest. No known guest (the profile read failed) reads nothing.

/** A session entry of the signed-in guest's, or null: another guest's,
 *  unparsable, or none. */
export function readOwned<T>(key: string, owner: string | null): T | null {
  if (!owner) return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    const kept = raw ? (JSON.parse(raw) as { owner?: unknown; value?: unknown }) : null;
    return kept && kept.owner === owner && kept.value !== undefined ? (kept.value as T) : null;
  } catch {
    return null;
  }
}

/** Keep `value` for the signed-in guest. No known guest keeps nothing. */
export function writeOwned(key: string, owner: string | null, value: unknown): void {
  if (!owner) return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ owner, value }));
  } catch {
    // Private mode: nothing is kept.
  }
}

export function dropOwned(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

export type OpenPrepay = { purchaseId: string; startedAt: number; voucher: string; partCents: number };

const LOCK_KEY = "mesita.pay.billPrepay.";
const openByPlace = new Map<string, OpenPrepay>();
let lockOwner: string | null = null;

/** The processing lock is the guest's and the place's, never the bill's: a
 *  resent bill with a new id still sees the Prepay that is running. Kept in
 *  this tab's session too, so a reload keeps card pay locked, and only for
 *  the guest who started it (MESITA-6057). */
export const openPrepays = {
  /** Who is signed in: PayCodeScreen sets it during its render, before
   *  useBillOffer reads a lock (identity-context's setViewer pattern). A
   *  new guest drops the last one's in-memory locks. */
  owner(id: string | null): void {
    if (id === lockOwner) return;
    lockOwner = id;
    openByPlace.clear();
  },
  get(placeId: string): OpenPrepay | null {
    const open = openByPlace.get(placeId) ?? readOwned<OpenPrepay>(LOCK_KEY + placeId, lockOwner);
    return open && typeof open.purchaseId === "string" ? open : null;
  },
  set(placeId: string, open: OpenPrepay): void {
    openByPlace.set(placeId, open);
    // Private mode or no known guest: the in-memory lock still holds.
    writeOwned(LOCK_KEY + placeId, lockOwner, open);
  },
  clear(placeId: string): void {
    openByPlace.delete(placeId);
    dropOwned(LOCK_KEY + placeId);
  },
};
