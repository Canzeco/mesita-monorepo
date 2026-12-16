import { catalogMap } from "@/lib/i18n/catalog-map";
import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import { callEdge, EdgeError } from "@/lib/edge";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";

// THE WALLET (MESITA-5428): the web's lib/api/wallet.ts for the three native
// pages it serves — a place's Loyalty Card (/wallet/place/<id>), Send Gift
// (/wallet/place/<id>/send) and the card picker (/wallet/send, the web's
// /tickets/gift too). Every amount is the server's (consumer-wallet-get);
// these screens format, never add.

// ONE WALLET READ (MESITA-5989): every screen that shows the wallet — the
// Loyalty Card, Send Gift, Pay's credit rows, Tickets › Vouchers, Gifts and
// Refunds, a credit, gift or refund ticket, Delete account — shares the one
// ["wallet"] query below, with this one schema, and derives its own view
// through `select`. One cache entry, one shape, one fetch.

/** What paid a purchase or a bill (MESITA-6798), as Stripe charged it. */
export const paidWithSchema = z.object({
  brand: z.string().nullish().catch(null),
  last4: z.string().nullish().catch(null),
  wallet: z.string().nullish().catch(null),
});

const entrySchema = z.object({
  /** The ledger line's id (MESITA-5989); null from an older server. */
  id: z.string().nullish().catch(null),
  kind: z.string().catch(""),
  amount_cents: z.number().catch(0),
  at: z.string().catch(""),
  pending: z.boolean().catch(false),
  available_at: z.string().nullish().catch(null),
  payment_id: z.string().nullish().catch(null),
  purchase_id: z.string().nullish().catch(null),
  /** The purchase's voucher key (MESITA-6769); `bid` is a won bid's credit. */
  voucher: z.string().nullish().catch(null),
  gift_id: z.string().nullish().catch(null),
  ticket_status: z.string().nullish().catch(null),
  refunded_cents: z.number().nullish().catch(null),
  reason: z.string().nullish().catch(null),
  paid_with: paidWithSchema.nullish().catch(null),
});
export type WalletEntry = z.infer<typeof entrySchema>;

const balanceSchema = z.object({
  place_id: z.string().catch(""),
  place: z
    .object({
      id: z.string().catch(""),
      slug: z.string().nullish().catch(null),
      name: z.string().nullish().catch(null),
      photo: z.string().nullish().catch(null),
      timezone: z.string().nullish().catch(null),
      /** The green Mesita Pay mark (MESITA-3514): a $0 card still shows. */
      mesita_pay: z.boolean().nullish().catch(null),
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
  /** The balance's newest movement (or when it was pinned): Pay's order. */
  last_at: z.string().optional().catch(undefined),
  /** MESITA-7124: credit the place owes since its Commerce account ended. It
   *  spends nowhere and is in no other amount here. */
  locked: z.object({ amount_cents: z.number(), since: z.string().catch(""), refund_ids: z.array(z.string()).catch([]), not_recovered: z.boolean().catch(false) }).nullish().catch(null),
});
export type WalletBalance = z.infer<typeof balanceSchema>;

const sentLinkSchema = z.object({
  gift_id: z.string(),
  place_id: z.string().catch(""),
  amount_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  created_at: z.string().catch(""),
  can_share: z.boolean().optional().catch(undefined),
});
export type SentLink = z.infer<typeof sentLinkSchema>;

const person = z.object({ name: z.string().catch(""), you: z.boolean().catch(false) }).nullish().catch(null);

const giftSchema = z.object({
  gift_id: z.string(),
  place_id: z.string().catch(""),
  amount_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  status: z.string().catch(""),
  ticket_status: z.string().nullish().catch(null),
  role: z.string().catch(""),
  created_at: z.string().catch(""),
  claimed_at: z.string().nullish().catch(null),
  taken_back_at: z.string().nullish().catch(null),
  entry: z.object({ kind: z.string().catch(""), available_at: z.string().nullish().catch(null) }).nullish().catch(null),
  place: z.object({ name: z.string().nullish().catch(null) }).nullish().catch(null),
  sender: person,
  recipient: person,
});
export type WalletGift = z.infer<typeof giftSchema>;

/** MESITA-6776: a purchase with no credit yet (no ledger line), Processing or
 *  Failed; Tickets › Vouchers lists it beside the credited ones. */
const purchaseSchema = z.object({
  purchase_id: z.string(),
  place_id: z.string().catch(""),
  voucher: z.string().nullish().catch(null),
  amount_cents: z.number().catch(0),
  bonus_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  created_at: z.string().catch(""),
  ticket_status: z.string().nullish().catch(null),
  place: z.object({ name: z.string().nullish().catch(null), photo: z.string().nullish().catch(null) }).nullish().catch(null),
});
export type WalletPurchase = z.infer<typeof purchaseSchema>;

/** MESITA-7131: what Mesita owes the guest for credit locked at a place whose
 *  Commerce account ended. `ticket_status` is the catalog's refund key, which
 *  the server works out; the phone never does. */
const refundSchema = z.object({
  refund_id: z.string(),
  place_id: z.string().catch(""),
  amount_cents: z.number(),
  currency: z.string(),
  ticket_status: z.string(),
  ended_at: z.string().catch(""),
  not_recovered_at: z.string().nullish().catch(null),
  place_paid_at: z.string().nullish().catch(null),
  available_on: z.string().nullish().catch(null),
  bounced: z.boolean().catch(false),
  sent_at: z.string().nullish().catch(null),
  paid_at: z.string().nullish().catch(null),
  place: z.object({ name: z.string().nullish().catch(null), photo: z.string().nullish().catch(null) }).nullish().catch(null),
});

const walletSchema = z.object({
  test_mode: z.boolean().catch(false),
  can_send: z.boolean().catch(false),
  // A purchase the server is still confirming (the web's useWallet
  // `confirming`): the screens say so and read again.
  settling: z.boolean().optional().catch(undefined),
  // MESITA-5655: the two legal lines, checked by checkoutCopyFrom.
  checkout_copy: z.unknown(),
  balances: z.array(balanceSchema).catch([]),
  sent_links: z.array(sentLinkSchema).catch([]),
  gifts: z.array(giftSchema).catch([]),
  /** MESITA-6776: absent from an older server: none. */
  purchases: z.array(purchaseSchema).catch([]),
  /** MESITA-7131: absent from an older server: none. */
  refunds: z.array(refundSchema).catch([]),
});
/** The wallet as consumer-wallet-get answers it, parsed once. */
export type WalletRead = z.infer<typeof walletSchema>;

export const WALLET_KEY = ["wallet"] as const;

export function readWallet(signal?: AbortSignal): Promise<WalletRead> {
  return callEdge("consumer-wallet-get", {}, walletSchema, { signal });
}

// WHICH CARDS SHOW, IN WHAT ORDER (MESITA-6292, the web's use-wallet.ts
// `credits`): money held always shows; a $0 balance only when the guest
// pinned it or the place takes Mesita Pay. Money first, then the $0 cards,
// each part newest movement first. Pay's Loyalty Cards and Send Gift's picker.
function hasMoney(b: WalletBalance): boolean {
  return b.available_cents > 0 || b.pending_cents > 0 || (b.locked?.amount_cents ?? 0) > 0;
}
const newestFirst = (a: WalletBalance, b: WalletBalance) => (b.last_at ?? "").localeCompare(a.last_at ?? "");

export function shownBalances(balances: WalletBalance[]): WalletBalance[] {
  const shown = balances.filter((b) => hasMoney(b) || b.pinned === true || b.place?.mesita_pay === true);
  return [...shown.filter(hasMoney).sort(newestFirst), ...shown.filter((b) => !hasMoney(b)).sort(newestFirst)];
}

/** The one wallet query; each screen passes its own `select`. */
export function walletQuery<T>(select: (read: WalletRead) => T) {
  return {
    queryKey: WALLET_KEY,
    queryFn: ({ signal }: { signal?: AbortSignal }) => readWallet(signal),
    select,
  };
}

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
  /** Credit locked since the place's Commerce account ended (MESITA-7124). */
  lockedCents: number;
  /** The Refund tickets that locked credit is paid through (MESITA-7131). */
  refundIds: string[];
  /** Mesita could not recover any of it, and will not pay it (MESITA-7180). */
  notRecovered: boolean;
  entries: WalletEntry[];
};

export type Wallet = { canSend: boolean; settling: boolean; cards: LoyaltyCard[]; sentLinks: SentLink[]; gifts: WalletGift[] };

/** How often a wallet with a purchase still confirming is read again (the
 *  web's SETTLING_RETRY_MS); the guest's live channel usually beats it. */
export const SETTLING_READ_MS = 4_000;

/** The Loyalty Card screens' view of the wallet read. */
export function toWallet(answer: WalletRead): Wallet {
  return {
    canSend: answer.can_send,
    settling: answer.settling === true,
    sentLinks: answer.sent_links,
    gifts: answer.gifts,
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
      lockedCents: b.locked?.amount_cents ?? 0,
      refundIds: b.locked?.refund_ids ?? [],
      notRecovered: b.locked?.not_recovered === true,
      entries: b.entries,
    })),
  };
}

/** Credit the guest still holds, Available and Pending, one total per
 *  currency, across every place (MESITA-5989): what Delete account says the
 *  guest gives up. The server's amounts, only added per currency. */
export function heldByCurrency(answer: Pick<WalletRead, "balances">): { currency: string; cents: number }[] {
  const totals = new Map<string, number>();
  for (const b of answer.balances) {
    const currency = b.currency.toLowerCase();
    totals.set(currency, (totals.get(currency) ?? 0) + b.available_cents + b.pending_cents);
  }
  return [...totals].map(([currency, cents]) => ({ currency, cents }));
}

/** The card holds locked credit and nothing else (MESITA-7124): it shows
 *  the locked amount. */
export function onlyLocked(c: Pick<LoyaltyCard, "lockedCents" | "availableCents" | "pendingCents">): boolean {
  return c.lockedCents > 0 && c.availableCents <= 0 && c.pendingCents <= 0;
}

/** Where unpaid locked credit's link goes: its one Refund, or Tickets › Refunds
 *  when several accounts of the place ended (MESITA-7131). */
export function refundPath(refundIds: readonly string[]): string {
  return refundIds.length === 1 ? `/tickets/refund?id=${encodeURIComponent(refundIds[0])}` : "/tickets?tab=refunds";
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
    card.lockedCents === 0 &&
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

/** The web's GIFT_REFUSAL, the sending side. */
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

// ── A card's history (the web's ENTRY_LABEL) ─────────────────────────────────

// The names that stay English (product and status words, Genesis L2) and the
// ones that explain, from the catalog in the guest's language (MESITA-5954).
const ENTRY_WORD: Record<string, string> = {
  voucher: "Voucher",
  spend: "Paid",
  gift_back: "Taken back",
};

const ENTRY_KEY: Record<string, string> = {
  prepay: "tickets.entry.prepay",
  bonus: "tickets.entry.bonus",
  // A retired cashback row (MESITA-5145) reads as the bonus it was (MESITA-6823).
  cashback: "tickets.entry.bonus",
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

/** A credit line's key in a /tickets/credit link: its ledger id, else (an older
 *  server) its kind and millisecond. */
export function entryKeyOf(e: Pick<WalletEntry, "id" | "kind" | "at">): string {
  return e.id ? e.id : `${e.kind}.${Date.parse(e.at)}`;
}

/** The rows with a page of their own: a bill's receipt, a credit movement's
 *  ticket (the web's entryHref). */
export function entryPath(placeId: string, e: WalletEntry): string | null {
  if (e.kind === "spend") return e.payment_id ? `/tickets/receipt?id=${encodeURIComponent(e.payment_id)}` : null;
  if (e.gift_id && (e.kind === "gift_out" || e.kind === "gift_in" || e.kind === "gift_back")) return `/tickets/gift?id=${encodeURIComponent(e.gift_id)}`;
  if (["prepay", "voucher", "bonus"].includes(e.kind) || (e.kind === "reversal" && e.purchase_id)) {
    return `/tickets/credit?placeId=${encodeURIComponent(placeId)}&entry=${encodeURIComponent(entryKeyOf(e))}`;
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

/** The next credit to land (MESITA-6779): the pending entry that lands
 *  soonest, its amount and its time; null when none has a time still ahead. */
export function nextLanding(entries: Pick<WalletEntry, "pending" | "available_at" | "amount_cents">[], now: number): { cents: number; at: string } | null {
  let next: { cents: number; at: string } | null = null;
  for (const e of entries) {
    if (!e.pending || !e.available_at || e.amount_cents <= 0 || !(Date.parse(e.available_at) > now)) continue;
    if (!next || Date.parse(e.available_at) < Date.parse(next.at)) next = { cents: e.amount_cents, at: e.available_at };
  }
  return next;
}

/** "2:41" under an hour, "2 h 41 min" from one: what a bonus pill counts. */
export function landsIn(iso: string, now: number): string {
  const sec = Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));
  if (sec < 3600) return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  const min = Math.ceil(sec / 60);
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
}

export function entryDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(guestTag(), { month: "short", day: "numeric", year: "numeric" });
}

// ── A place's visits (MESITA-6292, the web's TicketsBoard on the card) ───────

const visitSchema = z.object({
  tab_id: z.string(),
  place: z
    .object({ id: z.string().nullish().catch(null), name: z.string().nullish().catch(null), photo_url: z.string().nullish().catch(null) })
    .nullish()
    .catch(null),
  ticket_status: z.string().nullish().catch(null),
  state: z.string().nullish().catch(null),
  currency: z.string().catch("mxn"),
  bill_cents: z.number().nullish().catch(null),
  tip_cents: z.number().nullish().catch(null),
  created_at: z.string().catch(""),
  paid_at: z.string().nullish().catch(null),
  part_payment_ids: z.array(z.string()).catch([]),
});
export type GuestVisit = z.infer<typeof visitSchema>;

/** The guest's paid visits, newest 50 (consumer-visits-list); `before` asks
 *  for the 50 older than it (MESITA-4595). `truncated`: more are held. */
export function listVisits(before: string | null, signal?: AbortSignal): Promise<{ visits: GuestVisit[]; truncated: boolean }> {
  return callEdge(
    "consumer-visits-list",
    before ? { before } : {},
    z.object({ visits: z.array(visitSchema).catch([]), truncated: z.boolean().catch(false) }),
    { signal },
  );
}
