import { z } from "zod";
import i18n from "@/lib/i18n/config";
import { cardExpired } from "@/lib/card";
import { callEdge } from "@/lib/edge";
import { readSavedCards } from "@/lib/saved-cards";
import { shownBalances, type WalletEntry, type WalletRead } from "@/features/wallet";
import type { MethodCard } from "./method";
import type { PayDoor, PayPlace } from "./places";
import type { BillTyping, GuestBill } from "./visit";
import { cardStepSchema, type PrepayCardStep } from "./voucher-api";

const offers = z
  .object({
    sell: z.array(z.string()).catch([]),
    returning_pct: z.number().nullish().catch(null),
    returning_vip_pct: z.number().nullish().catch(null),
    voucher_pct: z.record(z.string(), z.number()).optional().catch(undefined),
    // MESITA-6779: each voucher's price here; absent from an older server.
    voucher_cents: z.record(z.string(), z.number()).optional().catch(undefined),
    // MESITA-5158: Admin › Offers' preview order (previewVoucherOf reads it).
    preview_order: z.array(z.string()).nullish().catch(null),
  })
  .catch({ sell: [] });

const placeSchema = z
  .object({
    place_id: z.string(),
    name: z.string().nullish().catch(null),
    photo: z.string().nullish().catch(null),
    distance_m: z.number().nullish().catch(null),
    address: z.string().nullish().catch(null),
    currency: z.string().nullish().catch(null),
    available_cents: z.number().catch(0),
    vouchers_on_sale: z.boolean().optional().catch(undefined),
    credits_ok: z.boolean().optional().catch(undefined),
    offers_ok: z.boolean().optional().catch(undefined),
    outside_ok: z.boolean().optional().catch(undefined),
    // MESITA-5732/5782: Pay Bill is on here; absent from an older server.
    checkout_ok: z.boolean().optional().catch(undefined),
    offers: offers.nullish().catch(null),
    visit_line: z.enum(["returning", "returning_vip"]).optional().catch(undefined),
  })
  .transform(
    (row): PayPlace => ({
      place_id: row.place_id,
      name: row.name ?? null,
      photo: row.photo ?? null,
      distance_m: row.distance_m ?? null,
      address: row.address ?? null,
      currency: row.currency ?? null,
      available_cents: row.available_cents,
      vouchers_on_sale: row.vouchers_on_sale,
      credits_ok: row.credits_ok,
      outside_ok: row.outside_ok,
      checkout_ok: row.checkout_ok,
      offers_ok: row.offers_ok,
      offers: row.offers ?? null,
      visit_line: row.visit_line,
    }),
  );

/** One Loyalty Card row on Pay (the deleted web guest app's WalletSection row): the balance
 *  is the server's Available; `pendingCents` still landing; `gone` the place
 *  left Mesita (the row says ask support and opens nothing). */
export type Credit = {
  placeId: string;
  name: string;
  photo: string | null;
  currency: string;
  availableCents: number;
  pendingCents: number;
  spendableCents: number;
  /** Locked since the place's Commerce account ended (MESITA-7124). */
  lockedCents: number;
  gone: boolean;
  canGift: boolean;
  /** The lines still landing, for the row's bonus pill (MESITA-6779). */
  pending: Pick<WalletEntry, "pending" | "available_at" | "amount_cents">[];
};

export function listPayPlaces(at: { lat: number; lng: number } | null, signal?: AbortSignal): Promise<PayPlace[]> {
  return callEdge(
    "consumer-pay-places-list",
    at ? { lat: at.lat, lng: at.lng } : {},
    z.object({ places: z.array(placeSchema).catch([]) }),
    { signal },
  ).then((answer) => answer.places);
}

/** Whether Pay Bill is on at one place (`consumer-pay-place-name-get`, the
 *  list's own rule): the place screen draws its Pay Bill button on true. */
export function readPayBillOn(placeId: string, signal?: AbortSignal): Promise<boolean> {
  return callEdge("consumer-pay-place-name-get", { place_id: placeId }, z.object({ checkout_ok: z.boolean().catch(false) }), { signal }).then(
    (answer) => answer.checkout_ok,
  );
}

/** ONE PAGE OF A DOOR'S LIST (MESITA-5323, the web's MESITA-5312): the
 *  server answers its row's Batch (Credits or Pay; Admin › Discovery ›
 *  Feeds) from `offset`, in the door's order,
 *  and where the next page starts (null at the end). `q` (2+ characters)
 *  pages only the places whose name contains it. */
export function listPayPlacesPage(
  args: { at: { lat: number; lng: number } | null; door: PayDoor; offset: number; q: string },
  signal?: AbortSignal,
): Promise<{ places: PayPlace[]; nextOffset: number | null }> {
  const body: Record<string, unknown> = { door: args.door === "prepay" ? "credits" : "pay", offset: args.offset };
  if (args.at) {
    body.lat = args.at.lat;
    body.lng = args.at.lng;
  }
  if (args.q.trim().length >= 2) body.q = args.q.trim();
  return callEdge(
    "consumer-pay-places-list",
    body,
    z.object({ places: z.array(placeSchema).catch([]), next_offset: z.number().int().nullish().catch(null) }),
    { signal },
  ).then((r) => ({
    places: r.places,
    // An older function answers every place and no next_offset: one page.
    nextOffset: typeof r.next_offset === "number" && r.next_offset > args.offset ? r.next_offset : null,
  }));
}

/** THE GIFT BUTTON ON PAY (MESITA-4520/5112, the deleted web guest app's PlaceActionRow
 *  giftHref): a black box beside a credit row, Send Gift's door, live only
 *  while the wallet can send and that card has something to send. */
function creditsFrom(answer: WalletRead): Credit[] {
  return answer.balances.map((row) => {
    const gone = row.place === null;
    return {
      placeId: row.place_id,
      name: row.place?.name || i18n.t("pay.code.aPlace"),
      photo: row.place?.photo ?? null,
      currency: row.currency,
      availableCents: Math.max(row.available_cents, 0),
      pendingCents: gone ? 0 : Math.max(row.pending_cents, 0),
      spendableCents: row.spendable_cents,
      lockedCents: row.locked?.amount_cents ?? 0,
      gone,
      canGift: !gone && answer.can_send && row.spendable_cents > 0,
      pending: gone ? [] : row.entries.filter((e) => e.pending),
    };
  });
}

/** Pay's credit rows and whether a purchase is still being confirmed
 *  (`settling`, the deleted web guest app's WalletSection line). Only the cards that show, in
 *  the web's order (shownBalances, MESITA-6292). */
export function payWalletFrom(answer: WalletRead): { credits: Credit[]; settling: boolean; canSend: boolean } {
  return { credits: creditsFrom({ ...answer, balances: shownBalances(answer.balances) }), settling: answer.settling === true, canSend: answer.can_send };
}

// ── Pay's Payment Method card (MESITA-6212, the deleted web guest app's PayMethodCard) ────────

export type PayMethodRead = { stored: unknown; cards: MethodCard[]; testMode: boolean };

/** The saved cards (unexpired) and the guest's stored way to pay. */
export function readPayMethod(signal?: AbortSignal): Promise<PayMethodRead> {
  return readSavedCards(signal).then((answer) => ({
    stored: answer.pay_method,
    testMode: answer.test_mode,
    cards: answer.cards.filter((card) => !cardExpired(card)).map((card) => ({ id: card.id, brand: card.brand, last4: card.last4 })),
  }));
}

const quoteSchema = z
  .object({
    outside_cents: z.number(),
    credit_cents: z.number().catch(0),
    cashback_bps: z.number().catch(0),
    cashback_cents: z.number().catch(0),
    cashback_capped: z.boolean().optional().catch(undefined),
  })
  .nullish()
  .catch(null);

const billSchema = z
  .object({
    id: z.string(),
    state: z.string(),
    version: z.number().catch(0),
    currency: z.string().catch("mxn"),
    bill_cents: z.number().nullish().catch(null),
    tip_cents: z.number().catch(0),
    expires_at: z.string().catch(""),
    attempt_id: z.string().nullish().catch(null),
    checking: z.boolean().optional().catch(undefined),
    not_received: z.boolean().optional().catch(false),
    paid_at: z.string().nullish().catch(null),
    other_quiet: z.object({ quiet_s: z.number(), closes_in_s: z.number() }).nullish().catch(null),
    left_by: z.enum(["guest", "waiter"]).nullish().catch(null),
    deadline_at: z.string().nullish().catch(null),
    ended_by: z.enum(["guest", "waiter", "timer"]).nullish().catch(null),
    not_mine: z.boolean().optional().catch(false),
    cancel_reason: z.string().nullish().catch(null),
    topic: z.string().nullish().catch(null),
    // MESITA-6656: the place takes Pay by card now (the Payment step only).
    card_pay: z.boolean().optional().catch(false),
    test_mode: z.boolean().optional().catch(false),
    tender: z.enum(["credits", "card", "cash"]).nullish().catch(null),
    place: z
      .object({
        id: z.string().nullish().catch(null),
        name: z.string().nullish().catch(null),
        photo_url: z.string().nullish().catch(null),
      })
      .catch({ id: null, name: null, photo_url: null }),
    quote: quoteSchema,
  })
  .transform(
    (bill): GuestBill => ({
      id: bill.id,
      state: bill.state,
      version: bill.version,
      currency: bill.currency,
      billCents: bill.bill_cents ?? null,
      tipCents: bill.tip_cents,
      expiresAt: bill.expires_at,
      attemptId: bill.attempt_id ?? null,
      checking: bill.checking === true,
      notReceived: bill.not_received === true,
      paidAt: bill.paid_at ?? null,
      otherQuietS: bill.other_quiet ? bill.other_quiet.closes_in_s : null,
      leftBy: bill.left_by ?? null,
      deadlineAt: bill.deadline_at ?? bill.expires_at,
      endedBy: bill.ended_by ?? null,
      notMine: bill.not_mine === true,
      cancelReason: bill.cancel_reason ?? null,
      topic: bill.topic ?? null,
      cardPay: bill.card_pay === true,
      testMode: bill.test_mode === true,
      tender: bill.tender ?? null,
      place: { id: bill.place.id ?? null, name: bill.place.name ?? null, photo: bill.place.photo_url ?? null },
      quote: bill.quote
        ? {
            outsideCents: bill.quote.outside_cents,
            creditCents: bill.quote.credit_cents,
            cashbackBps: bill.quote.cashback_bps,
            cashbackCents: bill.quote.cashback_cents,
            cashbackCapped: bill.quote.cashback_capped,
          }
        : null,
    }),
  );

const typingSchema = z
  .object({
    bill_cents: z.number().catch(0),
    tip_cents: z.number().catch(0),
    step: z.enum(["bill", "tip"]),
    deadline_at: z.string().nullish().catch(null),
  })
  .transform((row): BillTyping => ({ billCents: row.bill_cents, tipCents: row.tip_cents, step: row.step, deadlineAt: row.deadline_at ?? null }))
  .nullish()
  .catch(null);

export type PayCode = { url: string; expiresAt: string };
/** `serverTime` and `readAt` (this phone's clock mid-read) give the ticket clock's skew. */
/** `checkoutLimit` (MESITA-5762): a waiter's scan was refused in the last two
 *  minutes for the guest's hourly checkout limit, and no bill runs. */
export type PayCodeRead = { code: PayCode | null; bill: GuestBill | null; typing: BillTyping | null; serverTime: string | null; readAt: number; checkoutLimit: boolean };

export function readPayCode(
  args: { placeId?: string; billId?: string; mint?: boolean },
  signal?: AbortSignal,
): Promise<PayCodeRead> {
  const body: Record<string, string | boolean> = {};
  if (args.mint) body.mint = true;
  if (args.placeId) body.place_id = args.placeId;
  if (args.billId) body.bill_id = args.billId;
  const sent = Date.now();
  return callEdge(
    "consumer-pay-code-get",
    body,
    z.object({
      code: z.object({ url: z.string(), expires_at: z.string() }).nullish().catch(null),
      bill: billSchema.nullish().catch(null),
      typing: typingSchema,
      server_time: z.string().nullish().catch(null),
      checkout_limit: z.boolean().nullish().catch(null),
    }),
    { signal },
  ).then((answer) => ({
    code: answer.code ? { url: answer.code.url, expiresAt: answer.code.expires_at } : null,
    bill: answer.bill ?? null,
    typing: answer.typing ?? null,
    serverTime: answer.server_time ?? null,
    readAt: Math.round((sent + Date.now()) / 2),
    checkoutLimit: answer.checkout_limit === true,
  }));
}

/** THE AWAY READ (MESITA-5940): the app is leaving the screen (a locked
 *  phone, another app) with `billId` live. The server stamps the guest seen
 *  and excuses their silence for its lock allowance; it ends nothing. Fire
 *  and forget. `atTable` (MESITA-7096): the guest is paying their waiter, so
 *  they are excused for the rest of the ticket. */
export function awayPayBill(billId: string, atTable = false): void {
  void callEdge("consumer-pay-code-get", { away: true, bill_id: billId, ...(atTable ? { at_table: true } : {}) }, z.object({ away_until: z.string().nullish() }).passthrough(), {}).catch(() => undefined);
}

export function answerBill(
  billId: string,
  action: "accept" | "decline" | "not_mine" | "cancel" | "other_way",
  version?: number,
  // Accept only (MESITA-7096): false spends no credit on this bill.
  useCredits = true,
): Promise<void> {
  const body: Record<string, string | number | boolean> = { bill_id: billId, action };
  if (action === "accept") body.use_credits = useCredits;
  if (version !== undefined && (action === "accept" || action === "decline")) body.version = version;
  return callEdge("consumer-bill-answer", body, z.object({ outcome: z.string().optional() }).passthrough(), {
    mutation: true,
  }).then(() => undefined);
}

/** PAY BILL BY CARD (MESITA-6656, consumer-bill-answer tender card): the
 *  guest's saved card pays the rest of the bill and the tip, credit first
 *  (none with `useCredits` false),
 *  as a direct charge on the place's Stripe account. `card` says what Stripe
 *  did: succeeded (paid), processing (the bill poll says when) or
 *  requires_action (the bank's check, runBankCheck, then the poll). A
 *  refusal throws an EdgeError with the server's code (bill-card.ts). */
export function payBillByCard(billId: string, version: number, cardPmId: string, useCredits: boolean): Promise<{ status: string | null; card: PrepayCardStep | null }> {
  return callEdge(
    "consumer-bill-answer",
    { bill_id: billId, action: "accept", version, tender: "card", card_pm_id: cardPmId, use_credits: useCredits },
    z.object({ status: z.string().nullish().catch(null), card: cardStepSchema.nullish().catch(null) }).passthrough(),
    { mutation: true },
  ).then((r) => ({ status: r.status ?? null, card: r.card ?? null }));
}

/** A payment's proof (consumer-payment-get, the deleted web guest app's PayProof). Every
 *  amount is the server's cents; the screen only formats them. */
export type Receipt = {
  id: string;
  place: string;
  /** Premier tier (a number) and Mesita Payments, beside the name. */
  premier: boolean;
  status: string;
  currency: string;
  amountCents: number;
  creditCents: number;
  cardCents: number;
  tipCents: number;
  refundedCents: number;
  paidAt: string | null;
  seenAt: string | null;
  /** What staff scan: the proof's link. Null on a payment with no proof. */
  proofUrl: string | null;
  ticket: string | null;
  testMode: boolean;
};

export function getReceipt(id: string, signal?: AbortSignal): Promise<Receipt> {
  return callEdge(
    "consumer-payment-get",
    { payment_id: id },
    z.object({
      payment_id: z.string(),
      status: z.string().catch(""),
      amount_cents: z.number().catch(0),
      credit_cents: z.number().catch(0),
      card_cents: z.number().nullish().catch(null),
      tip_cents: z.number().nullish().catch(null),
      refunded_cents: z.number().nullish().catch(null),
      currency: z.string().catch("mxn"),
      paid_at: z.string().nullish().catch(null),
      proof_seen_at: z.string().nullish().catch(null),
      proof: z.object({ url: z.string(), token: z.string().nullish().catch(null) }).nullish().catch(null),
      ticket: z.string().nullish().catch(null),
      test_mode: z.boolean().catch(false),
      place: z
        .object({
          name: z.string().nullish().catch(null),
          marks: z.object({ tier: z.number().nullish().catch(null), mesita_pay: z.boolean().catch(false) }).nullish().catch(null),
        })
        .nullish()
        .catch(null),
    }),
    { signal },
  ).then((row) => ({
    id: row.payment_id,
    place: row.place?.name ?? i18n.t("pay.code.aPlace"),
    premier: (row.place?.marks?.tier ?? 0) > 0,
    status: row.status,
    currency: row.currency,
    amountCents: row.amount_cents,
    creditCents: row.credit_cents,
    cardCents: row.card_cents ?? 0,
    tipCents: row.tip_cents ?? 0,
    refundedCents: row.refunded_cents ?? 0,
    paidAt: row.paid_at ?? null,
    seenAt: row.proof_seen_at ?? null,
    proofUrl: row.proof?.url ?? null,
    ticket: row.ticket ?? null,
    testMode: row.test_mode,
  }));
}
