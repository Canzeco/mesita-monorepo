import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import { callEdge, EdgeError } from "@/lib/edge";
import { catalogMap } from "@/lib/i18n/catalog-map";
import i18n from "@/lib/i18n/config";

import { onlyLocked, type LoyaltyCard } from "./api";

// SENDING CREDIT TO A FRIEND (MESITA-3292): what the Send Gift button does,
// the gift's link, the three gift calls and the refusal lines.

/** Catalog keys (MESITA-5833); the screen reads them. */
export const GIFT_PENDING = "pay.gift.pending";
const GIFT_EMPTY = "pay.gift.emptyHere";

/** What the Send Gift button does: hidden when sending is closed, open with something
 *  spendable, else a dimmed button that says why. */
export function giftAction(canSend: boolean, card: LoyaltyCard): null | "open" | { blocked: string } {
  if (!canSend || card.gone) return null;
  if (card.spendableCents > 0) return "open";
  // MESITA-7124: nothing to send while all of it is locked.
  if (onlyLocked(card)) return null;
  return { blocked: card.availableCents + card.pendingCents > 0 ? GIFT_PENDING : GIFT_EMPTY };
}

// ── Sending credit to a friend (MESITA-3292) ─────────────────────────────────

/** The short link a friend opens (MESITA-4390): mesita.ai/g/<key>. */
export function giftLink(token: string): string {
  return `mesita.ai/g/${encodeURIComponent(token)}`;
}

export function sendCredit(args: { placeId: string; amountCents: number; requestId: string }): Promise<{
  giftId: string;
  amountCents: number;
  currency: string;
  token: string | null;
}> {
  return callEdge(
    "consumer-gift-send",
    { place_id: args.placeId, amount_cents: args.amountCents, request_id: args.requestId },
    z.object({
      gift_id: z.string().catch(""),
      amount_cents: z.number().catch(0),
      currency: z.string().catch("mxn"),
      token: z.string().nullish().catch(null),
    }),
    { mutation: true },
  ).then((r) => ({ giftId: r.gift_id, amountCents: r.amount_cents, currency: r.currency, token: r.token ?? null }));
}

/** An open gift's link again (MESITA-4390); null for one sent before links
 *  could be shown again: it can only be taken back. */
export function getGiftLink(giftId: string): Promise<string | null> {
  return callEdge(
    "consumer-gift-link-get",
    { gift_id: giftId },
    z.object({ token: z.string().nullish().catch(null) }),
    {},
  ).then((r) => r.token ?? null);
}

export function takeBackCredit(giftId: string): Promise<{ amountCents: number; currency: string }> {
  return callEdge(
    "consumer-gift-take-back",
    { gift_id: giftId },
    z.object({ amount_cents: z.number().catch(0), currency: z.string().catch("mxn") }),
    { mutation: true },
  ).then((r) => ({ amountCents: r.amount_cents, currency: r.currency }));
}

/** The gift refusal lines, the sending side. */
const GIFT_REFUSAL: Record<string, string> = catalogMap({
  not_live: "pay.giftRefusal.not_live",
  amount_required: "pay.giftRefusal.amount_required",
  above_cap: "pay.giftRefusal.above_cap",
  insufficient: "pay.giftRefusal.insufficient",
  too_many_open: "pay.giftRefusal.too_many_open",
  gone: "pay.giftRefusal.giftGone",
  place_gone: "pay.giftRefusal.place_gone",
  claimed: "pay.giftRefusal.claimed",
  taken_back: "pay.giftRefusal.alreadyBack",
});

export function giftRefusal(err: unknown, fallback: string, currency = "mxn"): string {
  if (err instanceof EdgeError) {
    const max = err.body.spendable_cents;
    if (err.code === "insufficient" && typeof max === "number") return i18n.t("pay.send.upTo", { amount: moneyLabel(max, currency) });
    // The limit is the server's (max_open, MESITA-6060); an answer without it
    // reads the line that names no number.
    if (err.code === "too_many_open") {
      const open = err.body.max_open;
      return typeof open === "number"
        ? i18n.t("pay.giftRefusal.too_many_open", { max: open })
        : i18n.t("pay.giftRefusal.too_many_open_any");
    }
    if (GIFT_REFUSAL[err.code]) return GIFT_REFUSAL[err.code];
  }
  return fallback;
}

/** A refusal the server gave on purpose: a new request id, not a replay. */
export function isRefusal(err: unknown): boolean {
  return err instanceof EdgeError && err.kind === "refusal";
}
