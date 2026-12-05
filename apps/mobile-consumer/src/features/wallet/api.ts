import { catalogMap } from "@/lib/i18n/catalog-map";
import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import { callEdge, EdgeError } from "@/lib/edge";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";

// THE WALLET (MESITA-5428): the web's lib/api/wallet.ts for the three native
// pages it serves — a place's Loyalty Card (/wallet/place/<id>), Send Gift
// (/wallet/place/<id>/send) and the card picker (/wallet/send, the web's
// /me/gift too). Every amount is the server's (consumer-wallet-get);
// these screens format, never add.

const entrySchema = z.object({
  kind: z.string().catch(""),
  amount_cents: z.number().catch(0),
  at: z.string().catch(""),
  pending: z.boolean().catch(false),
  available_at: z.string().nullish().catch(null),
  payment_id: z.string().nullish().catch(null),
  purchase_id: z.string().nullish().catch(null),
  gift_id: z.string().nullish().catch(null),
  reason: z.string().nullish().catch(null),
});
export type WalletEntry = z.infer<typeof entrySchema>;

const balanceSchema = z.object({
  place_id: z.string(),
  place: z
    .object({
      id: z.string().catch(""),
      slug: z.string().nullish().catch(null),
      name: z.string().nullish().catch(null),
      photo: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null),
  currency: z.string().catch("mxn"),
  balance_cents: z.number().catch(0),
  available_cents: z.number().catch(0),
  pending_cents: z.number().catch(0),
  spendable_cents: z.number().catch(0),
  offers: z.object({ sell: z.array(z.string()).catch([]) }).nullish().catch(null),
  entries: z.array(entrySchema).catch([]),
  pinned: z.boolean().optional().catch(undefined),
});

const sentLinkSchema = z.object({
  gift_id: z.string(),
  place_id: z.string().catch(""),
  amount_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  created_at: z.string().catch(""),
  can_share: z.boolean().optional().catch(undefined),
});
export type SentLink = z.infer<typeof sentLinkSchema>;

/** One Loyalty Card: a place the guest holds (or held) credit at. `gone`:
 *  the place left Mesita; the money stays the guest's. */
export type LoyaltyCard = {
  placeId: string;
  name: string;
  photo: string | null;
  currency: string;
  balanceCents: number;
  availableCents: number;
  pendingCents: number;
  spendableCents: number;
  sells: boolean;
  gone: boolean;
  pinned: boolean;
  entries: WalletEntry[];
};

export type Wallet = { canSend: boolean; cards: LoyaltyCard[]; sentLinks: SentLink[] };

export const WALLET_KEY = ["wallet"] as const;

export function getWallet(signal?: AbortSignal): Promise<Wallet> {
  return callEdge(
    "consumer-wallet-get",
    {},
    z.object({
      can_send: z.boolean().catch(false),
      balances: z.array(balanceSchema).catch([]),
      sent_links: z.array(sentLinkSchema).catch([]),
    }),
    { signal },
  ).then((answer) => ({
    canSend: answer.can_send,
    sentLinks: answer.sent_links,
    cards: answer.balances.map((b) => ({
      placeId: b.place_id,
      name: b.place?.name ?? "A Mesita place",
      photo: b.place?.photo ?? null,
      currency: b.currency,
      balanceCents: b.balance_cents,
      availableCents: b.available_cents,
      pendingCents: b.pending_cents,
      spendableCents: b.spendable_cents,
      sells: (b.offers?.sell.length ?? 0) > 0,
      gone: b.place === null,
      pinned: b.pinned === true,
      entries: b.entries,
    })),
  }));
}

/** The web's canRemoveLoyaltyCard (MESITA-3605): a card the guest pinned
 *  that holds nothing and has no history. The server checks again. */
export function canRemoveCard(card: LoyaltyCard): boolean {
  return (
    card.pinned &&
    card.balanceCents === 0 &&
    card.availableCents === 0 &&
    card.pendingCents === 0 &&
    card.spendableCents === 0 &&
    card.entries.length === 0
  );
}

export function removeLoyaltyCard(placeId: string): Promise<void> {
  return callEdge("consumer-loyalty-card-remove", { place_id: placeId }, z.object({}).passthrough(), {
    mutation: true,
  }).then(() => undefined);
}

/** Catalog keys (MESITA-5833); the screen reads them. */
export const GIFT_PENDING = "pay.gift.pending";
const GIFT_EMPTY = "pay.gift.emptyHere";

/** The web's giftAction: hidden when sending is closed, open with something
 *  spendable, else a dimmed button that says why. */
export function giftAction(canSend: boolean, card: LoyaltyCard): null | "open" | { blocked: string } {
  if (!canSend || card.gone) return null;
  if (card.spendableCents > 0) return "open";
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

/** The web's GIFT_REFUSAL, the sending side. */
const GIFT_REFUSAL: Record<string, string> = catalogMap({
  not_live: "pay.giftRefusal.not_live",
  amount_required: "pay.giftRefusal.amount_required",
  above_cap: "pay.giftRefusal.above_cap",
  insufficient: "pay.giftRefusal.insufficient",
  too_many_open: "pay.giftRefusal.too_many_open",
  gone: "pay.giftRefusal.giftGone",
  claimed: "pay.giftRefusal.claimed",
  taken_back: "pay.giftRefusal.alreadyBack",
});

export function giftRefusal(err: unknown, fallback: string, currency = "mxn"): string {
  if (err instanceof EdgeError) {
    const max = err.body.spendable_cents;
    if (err.code === "insufficient" && typeof max === "number") return i18n.t("pay.send.upTo", { amount: moneyLabel(max, currency) });
    if (GIFT_REFUSAL[err.code]) return GIFT_REFUSAL[err.code];
  }
  return fallback;
}

/** A refusal the server gave on purpose: a new request id, not a replay. */
export function isRefusal(err: unknown): boolean {
  return err instanceof EdgeError && err.kind === "refusal";
}

// ── A card's history (the web's ENTRY_LABEL) ─────────────────────────────────

// The names that stay English (product and status words, Genesis L2) and the
// ones that explain, from the catalog in the guest's language (MESITA-5954).
const ENTRY_WORD: Record<string, string> = {
  voucher: "Voucher",
  cashback: "Cashback",
  spend: "Paid",
  gift_back: "Taken back",
};

const ENTRY_KEY: Record<string, string> = {
  prepay: "tickets.entry.prepay",
  bonus: "tickets.entry.bonus",
  story: "tickets.entry.story",
  reversal: "tickets.entry.refund",
  refund: "tickets.entry.refund",
  gift_out: "tickets.entry.giftOut",
  gift_in: "tickets.entry.giftIn",
};

export function entryLabel(e: WalletEntry): string {
  if (e.kind === "reversal") {
    return i18n.t(e.purchase_id ? "tickets.entry.purchaseRefunded" : e.payment_id ? "tickets.credit.takenBack" : "tickets.entry.refund");
  }
  const key = ENTRY_KEY[e.kind];
  return key ? i18n.t(key) : (ENTRY_WORD[e.kind] ?? e.kind);
}

/** The rows with a page of their own: a bill's receipt, a credit movement's
 *  ticket (the web's entryHref). */
export function entryPath(placeId: string, e: WalletEntry): string | null {
  if (e.kind === "spend") return e.payment_id ? `/pay/receipt?id=${encodeURIComponent(e.payment_id)}` : null;
  if (e.gift_id && (e.kind === "gift_out" || e.kind === "gift_in" || e.kind === "gift_back")) return `/me/gift?id=${encodeURIComponent(e.gift_id)}`;
  if (["prepay", "voucher", "bonus"].includes(e.kind) || (e.kind === "reversal" && e.purchase_id)) {
    return `/me/credit?placeId=${encodeURIComponent(placeId)}&entry=${encodeURIComponent(`${e.kind}.${Date.parse(e.at)}`)}`;
  }
  return null;
}

/** "available in 25 min" for a pending entry, or "available soon", in the
 *  guest's language (MESITA-5954): "disponible en 25 min". */
export function availableIn(iso: string | null | undefined, now: number): string {
  if (!iso) return i18n.t("tickets.credit.availableSoon");
  const ms = Date.parse(iso) - now;
  if (!(ms > 0)) return i18n.t("tickets.credit.availableSoon");
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return i18n.t("tickets.credit.availableIn", { time: `${min} min` });
  const h = Math.floor(min / 60);
  const m = min % 60;
  return i18n.t("tickets.credit.availableIn", { time: m ? `${h} h ${m} min` : `${h} h` });
}

export function entryDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(guestTag(), { month: "short", day: "numeric", year: "numeric" });
}
