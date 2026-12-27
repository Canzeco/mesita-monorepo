import { z } from "zod";

import { callEdge, anyAnswer } from "@/lib/edge";
import i18n from "@/lib/i18n/config";

// THE WALLET (MESITA-5428): the reads and writes for the three native
// pages it serves — a place's Loyalty Card (/wallet/place/<id>), Send Gift
// (/wallet/place/<id>/send) and the card picker (/wallet/send).
// Every amount is the server's (consumer-wallet-get);
// these screens format, never add.
// Sending a gift is gifts.ts; a card's history lines are entries.ts.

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
  paid_with: paidWithSchema.nullish().catch(null),
  /** Stripe's reference of the purchase's payment (MESITA-8051); null from an older server. */
  payment_ref: z.string().nullish().catch(null),
});
export type WalletEntry = z.infer<typeof entrySchema>;

const balanceSchema = z.object({
  place_id: z.string().catch(""),
  place: z
    .object({
      id: z.string().catch(""),
      name: z.string().nullish().catch(null),
      photo: z.string().nullish().catch(null),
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
  /** MESITA-7124: credit the place owes since its Merchant account ended. It
   *  spends nowhere and is in no other amount here. */
  locked: z.object({ amount_cents: z.number(), since: z.string().catch(""), refund_ids: z.array(z.string()).catch([]), not_recovered: z.boolean().catch(false) }).nullish().catch(null),
});
export type WalletBalance = z.infer<typeof balanceSchema>;

const sentLinkSchema = z.object({
  gift_id: z.string(),
  place_id: z.string().catch(""),
  amount_cents: z.number().catch(0),
  created_at: z.string().catch(""),
  can_share: z.boolean().optional().catch(undefined),
});
type SentLink = z.infer<typeof sentLinkSchema>;

const person = z.object({ name: z.string().catch(""), you: z.boolean().catch(false) }).nullish().catch(null);

const giftSchema = z.object({
  gift_id: z.string(),
  place_id: z.string().catch(""),
  amount_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  status: z.string().catch(""),
  ticket_status: z.string().nullish().catch(null),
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
 *  Merchant account ended. `ticket_status` is the catalog's refund key, which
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
  // A purchase the server is still confirming:
  // the screens say so and read again.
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

/** `special: true` (MESITA-7727): a Special purchase still Processing, or
 *  Failed, is listed in Tickets like any other. The server changes nothing
 *  for a guest with none, or while its gate is off. */
function readWallet(signal?: AbortSignal): Promise<WalletRead> {
  return callEdge("consumer-wallet-get", { special: true }, walletSchema, { signal });
}

// WHICH CARDS SHOW, IN WHAT ORDER (MESITA-6292):
// money held always shows; a $0 balance only when the guest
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
  /** Credit locked since the place's Merchant account ended (MESITA-7124). */
  lockedCents: number;
  /** The Refund tickets that locked credit is paid through (MESITA-7131). */
  refundIds: string[];
  /** Mesita could not recover any of it, and will not pay it (MESITA-7180). */
  notRecovered: boolean;
  entries: WalletEntry[];
};

type Wallet = { canSend: boolean; settling: boolean; cards: LoyaltyCard[]; sentLinks: SentLink[]; gifts: WalletGift[] };

/** How often a wallet with a purchase still confirming is read again;
 *  the guest's live channel usually beats it. */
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
      name: b.place?.name ?? i18n.t("pay.label.aMesitaPlace"),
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

/** MESITA-7728: the guest's purchases the server has not decided (no credit
 *  yet, and not failed). With Payments off, Me keeps Tickets while one is. */
export function undecidedPurchases(answer: Pick<WalletRead, "purchases">): number {
  return answer.purchases.filter((p) => p.ticket_status !== "failed").length;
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

/** Whether a card can be removed (MESITA-3605): a card the guest pinned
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
  return callEdge("consumer-loyalty-card-remove", { place_id: placeId }, anyAnswer, {
    mutation: true,
  }).then(() => undefined);
}

// ── A place's visits (MESITA-6292) ───────

const visitSchema = z.object({
  tab_id: z.string(),
  place: z
    .object({ id: z.string().nullish().catch(null) })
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
