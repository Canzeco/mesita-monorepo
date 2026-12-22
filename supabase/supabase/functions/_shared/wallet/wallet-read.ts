// The signed-in guest's Wallet in one read: settle open purchases, balances,
// gifts, places, offers and (with_cards) saved cards
// (consumer-wallet-get, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readCashbackDefaults, readPreviewOrder, voucherBonusFrom } from "./cashback.ts";
import { errorMessage } from "../core/errors.ts";
import { flagOn } from "../core/flags.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { type PaymentKey, SETTINGS_COLUMNS, settingsFromRow } from "../business/payments-settings.ts";
import { chargesEnabledByPlace } from "../business/payments-stripe-state.ts";
import { cashbackOffer, listRowMoney } from "../business/payments-list-row.ts";
import { readMoneyConfig, sendingOn } from "./money-config.ts";
import { guestCheckoutCopy } from "./checkout-copy.ts";
import { readCheckoutCopy } from "./checkout-copy-read.ts";
import { readRefunds, refundTickets } from "../refunds/refund.ts";
import { lockedByPlace, withLocked } from "./locked-credit.ts";
import { readPins, withPins } from "./loyalty-cards.ts";
import { MONEY_CURRENCY, voucherBonusBps } from "./money.ts";
import {
  balanceKey,
  balancesOf,
  type Entry,
  type OpenPurchase,
  type PurchaseStatusRow,
  readWalletPlaces,
  settleAll,
  type SettleOutcome,
  ticketStatusesOf,
  withTicketStatus,
} from "./wallet.ts";
import { readPayMethod, readSavedCards } from "./cards.ts";
import { guestSell } from "./vouchers.ts";
import { isSpecialVoucher, SPECIAL_PRICE_OF } from "./money-state.ts";
import { specialShown, withoutSpecial } from "./special.ts";
import { paidWith } from "./paid-card.ts";
import { voucherTicketStatus } from "../tickets/catalog.ts";
import { type GiftEntryRow, giftPeopleIds, type GiftRow, giftTickets, type PersonRow } from "./wallet-gifts.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";

/** How long one read waits on Stripe for every open purchase together. */
const SETTLE_BUDGET_MS = 3000;

/** The ledger reads the balances are built from. Read again after settling
 *  (settling writes entries). */
function readLedger(admin: SupabaseClient, userId: string, livemode: boolean) {
  return Promise.all([
    admin
      .from("wallet_entries")
      .select("id, place_id, kind, amount_cents, currency, created_at, available_at, payment_id, purchase_id, gift_id, reason")
      .eq("consumer_id", userId)
      .eq("livemode", livemode)
      .order("created_at", { ascending: false })
      .limit(1000), // newest 1000 across places; a heavy guest's oldest history can stop short (MESITA-3750)
    admin.rpc("wallet_balances", { p_consumer_id: userId, p_livemode: livemode }),
    // The guest's purchases: what each gave back to the card (MESITA-4915)
    // and what its catalog status is read from (MESITA-5545).
    admin
      .from("wallet_purchases")
      .select(PURCHASE_COLUMNS)
      .eq("consumer_id", userId)
      .eq("livemode", livemode)
      .order("created_at", { ascending: false })
      .limit(1000), // newest 1000, abandoned ones included; an older purchase a shown line belongs to is read by id (readShownPurchases, MESITA-5612)
  ]);
}

const PURCHASE_COLUMNS = "id, refunded_cents, status, dispute_status, paid_at, place_id, voucher, amount_cents, bonus_cents, currency, created_at, pay_with, card_brand, card_last4";

/** A wallet_purchases row as the Wallet reads it. The purchase's own facts
 *  (MESITA-6776) are absent on a row built in memory. */
export type PurchaseRow = PurchaseStatusRow & {
  refunded_cents: number | null;
  place_id?: string;
  voucher?: string | null;
  amount_cents?: number;
  bonus_cents?: number;
  currency?: string;
  created_at?: string;
  /** What paid it (MESITA-6798, paid-card.ts). */
  pay_with?: string | null;
  card_brand?: string | null;
  card_last4?: string | null;
};

/** MESITA-6776: how long a Failed purchase stays on Tickets › Vouchers. */
export const FAILED_PURCHASE_SHOWN_MS = 7 * 24 * 60 * 60_000;

/** A purchase with no credit yet, as Tickets › Vouchers lists it. */
type PurchaseTicket = {
  purchase_id: string;
  place_id: string;
  voucher: string | null;
  amount_cents: number;
  bonus_cents: number;
  currency: string;
  created_at: string;
  ticket_status: "processing" | "failed";
};

/** MESITA-6776: THE PURCHASES NO LEDGER LINE SHOWS. A purchase that was never
 *  credited has no entry, so Tickets › Vouchers (built from entries) would
 *  never show it: every one still Processing (opening, open, or under review
 *  and never paid), and every one Failed in the last 7 days, newest first,
 *  by the catalog's own mapper. A bid's purchase is its bid's ticket, never
 *  here. Pure. */
export function uncreditedPurchases(rows: PurchaseRow[], nowMs: number): PurchaseTicket[] {
  const out: PurchaseTicket[] = [];
  for (const r of rows) {
    if (r.voucher === "bid" || !r.place_id || !r.created_at) continue;
    const s = voucherTicketStatus(r, nowMs);
    if (s !== "processing" && s !== "failed") continue;
    if (s === "failed" && nowMs - Date.parse(r.created_at) > FAILED_PURCHASE_SHOWN_MS) continue;
    out.push({
      purchase_id: r.id,
      place_id: r.place_id,
      voucher: r.voucher ?? null,
      amount_cents: r.amount_cents ?? 0,
      bonus_cents: r.bonus_cents ?? 0,
      currency: r.currency ?? MONEY_CURRENCY,
      created_at: r.created_at,
      ticket_status: s,
    });
  }
  return out.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

type Rows<T> = { data: T[]; error: { message: string } | null };

/** Rows of `table` by id, never more than ID_CHUNK ids in one request (an
 *  `in` list rides in the URL: 1,000 uuids are about 37 KB, refused for its
 *  length). The requests run side by side; no ids, no request; one failed
 *  request fails the read (MESITA-5612). */
export async function readByIds<T>(admin: SupabaseClient, table: string, columns: string, ids: string[]): Promise<Rows<T>> {
  const results = await Promise.all(chunked(ids, ID_CHUNK).map((some) => admin.from(table).select(columns).in("id", some)));
  const failed = results.find((r) => r.error);
  if (failed?.error) return { data: [], error: { message: failed.error.message } };
  return { data: results.flatMap((r) => (r.data ?? []) as T[]), error: null };
}

/** Every purchase a shown line belongs to (MESITA-5612). `newest` is the
 *  ledger read's page, which stops at 1000 rows and counts abandoned
 *  purchases; a line whose purchase is older than that page has it read by
 *  id here, so it keeps its `refunded_cents` and its catalog status. An
 *  ordinary guest has none and makes no request. */
export async function readShownPurchases(
  admin: SupabaseClient,
  entries: Array<Pick<Entry, "purchase_id">>,
  newest: PurchaseRow[],
): Promise<Rows<PurchaseRow>> {
  const have = new Set(newest.map((p) => p.id));
  const older = [...new Set(entries.flatMap((e) => (e.purchase_id && !have.has(e.purchase_id) ? [e.purchase_id] : [])))];
  const rest = await readByIds<PurchaseRow>(admin, "wallet_purchases", PURCHASE_COLUMNS, older);
  return rest.error ? rest : { data: [...newest, ...rest.data], error: null };
}

/** The Wallet's one answer for `userId`; `sessionId` is Checkout's return.
 *
 *  THREE WAVES (MESITA-5503: the reads ran one after another, ~11 round
 *  trips, p50 0.8 s): every read that needs only the guest goes in wave 1;
 *  wave 2 needs wave 1's place ids; then the answer is put together. Only
 *  a guest with an open purchase waits on Stripe (settling), then reads
 *  the ledger again. */
/** MESITA-7718: the voucher key a ledger line carries. Credit a guest holds
 *  is never hidden, so a Special purchase's line is always there and always
 *  counts in the balance. To a client that asked for Special (gate on) it
 *  carries its own key and `voucher_kind: "special"`; to every other client
 *  it carries the key of the Standard voucher of the same price, a key that
 *  client already knows. A line of any other purchase is what it was. Pure. */
export function lineVoucher(voucher: string | null | undefined, showSpecial: boolean): { voucher: string | null; voucher_kind?: "special" } {
  if (!isSpecialVoucher(voucher)) return { voucher: voucher ?? null };
  return showSpecial ? { voucher, voucher_kind: "special" } : { voucher: SPECIAL_PRICE_OF[voucher] };
}

export async function readWallet(
  admin: SupabaseClient,
  userId: string,
  input: { sessionId: string | null; withCards: boolean; special?: boolean },
): Promise<Response> {
  const { sessionId } = input;

  const livemode = paymentsLivemode();
  // Started first, awaited last: Stripe's card list runs beside the reads.
  const cardsRead = input.withCards ? readSavedCards(admin, userId, livemode) : null;
  const payMethodRead = input.withCards ? readPayMethod(admin, userId) : null;

  // ── Wave 1: everything that needs only the guest ──────────────────────
  const [openRes, ledger, pinsRes, giftRes, moneyConfig, previewOrder, cashbackDefaults, refundsRes, checkoutCopy] = await Promise.all([
    admin
      .from("wallet_purchases")
      .select("id, stripe_checkout_session_id, stripe_account_id, created_at, voucher, stripe_payment_intent_id")
      .eq("consumer_id", userId)
      .eq("livemode", livemode)
      .in("status", ["opening", "open"])
      .order("created_at", { ascending: true })
      .limit(20),
    readLedger(admin, userId, livemode),
    // PINNED LOYALTY CARDS (MESITA-3582).
    readPins(admin, userId),
    // EVERY GIFT SENT OR RECEIVED (MESITA-4036).
    admin
      .from("wallet_gifts")
      .select("id, sender_id, recipient_id, place_id, amount_cents, currency, status, created_at, claimed_at, taken_back_at, token_sealed")
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .eq("livemode", livemode)
      .order("created_at", { ascending: false })
      .limit(100),
    readMoneyConfig(admin),
    // MESITA-5158: Admin › Offers' preview order, so the Wallet's preview
    // picks the same voucher as Home (never throws).
    readPreviewOrder(admin),
    // MESITA-4702: the cashback package. A failed read shows no cashback
    // slide rather than a wrong rate.
    readCashbackDefaults(admin).catch((err) => {
      console.error("[consumer-wallet-get] cashback", errorMessage(err));
      return null;
    }),
    // MESITA-7131: what Mesita owes the guest for places whose Commerce
    // account ended. Until it is sent it is also their credit locked there.
    readRefunds(admin, { livemode, consumerId: userId }).catch((err) => ({ error: errorMessage(err) })),
    readCheckoutCopy(admin),
  ]);

  // ── Settle what is still open ──────────────────────────────────────────
  if (openRes.error) return json({ ok: false, error: `purchases: ${openRes.error.message}` }, 500);
  let outcome: SettleOutcome | "none" | undefined = sessionId ? "none" : undefined;
  let settling: string[] = [];
  const key = paymentsStripeKey();
  const purchases = (openRes.data ?? []) as OpenPurchase[];
  let [entriesRes, sumsRes, refundRes] = ledger;
  if (key && purchases.length > 0) {
    const res = await settleAll(admin, stripeClient(key), purchases, Date.now(), SETTLE_BUDGET_MS);
    settling = res.settling;
    if (sessionId) {
      const mine = purchases.find((p) => p.stripe_checkout_session_id === sessionId);
      if (mine) outcome = res.outcomes.get(mine.id) ?? "pending";
    }
    // Settling credits entries: read the ledger again.
    [entriesRes, sumsRes, refundRes] = await readLedger(admin, userId, livemode);
  }

  // ── Balances ───────────────────────────────────────────────────────────
  if (entriesRes.error) return json({ ok: false, error: `entries: ${entriesRes.error.message}` }, 500);
  if (sumsRes.error) return json({ ok: false, error: `balances: ${sumsRes.error.message}` }, 500);
  if (refundRes.error) return json({ ok: false, error: `refunds: ${refundRes.error.message}` }, 500);
  const spendable = new Map<string, number>();
  const totals = new Map<string, { available_cents: number; pending_cents: number }>();
  for (const r of (sumsRes.data ?? []) as Array<{ place_id: string; currency: string; spendable_cents: number; available_cents: number; pending_cents: number }>) {
    const key = balanceKey(r.place_id, r.currency);
    spendable.set(key, r.spendable_cents);
    totals.set(key, { available_cents: r.available_cents, pending_cents: r.pending_cents });
  }
  const entries = (entriesRes.data ?? []) as Entry[];
  // MESITA-7123: the sums are the open Commerce account's. A line of an older
  // account is history: its place holds nothing, rather than that line's sum.
  for (const e of entries) {
    const k = balanceKey(e.place_id, e.currency);
    if (!totals.has(k)) totals.set(k, { available_cents: 0, pending_cents: 0 });
  }
  const shownRes = await readShownPurchases(admin, entries, (refundRes.data ?? []) as PurchaseRow[]);
  if (shownRes.error) return json({ ok: false, error: `refunds: ${shownRes.error.message}` }, 500);
  const purchaseRows = shownRes.data;
  const refunded = new Map(
    purchaseRows.filter((r) => (r.refunded_cents ?? 0) > 0).map((r) => [r.id, r.refunded_cents as number]),
  );
  // MESITA-6769: each line carries its purchase's voucher key, so Tickets ›
  // Vouchers can leave out a won bid's credit (Tickets › Bids shows it). The
  // credit still counts in the balance.
  const voucherOf = new Map(purchaseRows.flatMap((r) => (r.voucher ? [[r.id, r.voucher] as const] : [])));
  // MESITA-7718: Special purchases, for a client that asks while the gate is
  // on. The gate is read only when the guest has one; with none, nothing
  // below changes anything.
  const showSpecial = purchaseRows.some((r) => isSpecialVoucher(r.voucher)) && await specialShown(admin, input.special === true, moneyConfig);
  // MESITA-6798: what paid each purchase, for its ticket.
  const paidWithOf = new Map(purchaseRows.map((r) => [r.id, paidWith(r)] as const));
  // A pinned place with no entries reads as a $0 card after the ones
  // holding money, never twice.
  if (!pinsRes.ok) return json({ ok: false, error: pinsRes.error }, 500);
  // A failed read never hides money a guest is owed: the Wallet asks again.
  if ("error" in refundsRes) return json({ ok: false, error: `owed: ${refundsRes.error}` }, 500);
  const refunds = refundsRes.length === 0 ? [] : refundTickets(refundsRes, await flagOn(admin, "global_payouts"));
  const balances = withLocked(withPins(balancesOf(entries, Date.now(), spendable, refunded, totals), pinsRes.pins, MONEY_CURRENCY), lockedByPlace(refundsRes));

  // Tickets' one Gifts list, sender on the left, receiver on the right. The
  // open ones the guest sent are also the credit links (MESITA-3292), whose
  // gift_out already took the credit off the balances above.
  if (giftRes.error) return json({ ok: false, error: `gifts: ${giftRes.error.message}` }, 500);
  const gifts = (giftRes.data ?? []) as GiftRow[];
  const sentLinks = gifts.filter((g) => g.sender_id === userId && g.status === "open").slice(0, 50);
  const giftIds = gifts.map((g) => g.id);
  // A gift line whose gift is older than the list above (MESITA-5545): its
  // status is read by id, so every gift line has its catalog status.
  const listed = new Set(giftIds);
  const olderGiftIds = [...new Set(entries.flatMap((e) => (e.gift_id && !listed.has(e.gift_id) ? [e.gift_id] : [])))];
  // MESITA-6776: what was bought and never credited, from the newest page
  // (read again after settling), and its places' names.
  const uncredited = uncreditedPurchases(withoutSpecial(purchaseRows, showSpecial), Date.now());
  const ids = [
    ...new Set([...balances.map((b) => b.place_id), ...gifts.map((g) => g.place_id), ...uncredited.map((p) => p.place_id), ...refunds.map((r) => r.place_id)]),
  ];
  const empty = { data: [], error: null };

  // ── Wave 2: what needs the place ids ──────────────────────────────────
  const [peopleRes, giftEntriesRes, placesRes, charging, settingsRes, doneRes, olderGiftsRes] = await Promise.all([
    // The people and the guest's own ledger lines behind the gifts. A failed
    // read only blanks names and entry links; the money is unaffected.
    giftIds.length === 0 ? empty : admin.from("consumers").select("id, first_name, avatar_url").in("id", giftPeopleIds(gifts)),
    giftIds.length === 0
      ? empty
      : admin.from("wallet_entries").select("gift_id, kind, created_at, available_at").eq("consumer_id", userId).in("gift_id", giftIds),
    readWalletPlaces(admin, ids),
    chargesEnabledByPlace(admin, ids, livemode),
    ids.length > 0 ? admin.from("place_settings").select(`place_id, ${SETTINGS_COLUMNS}`).in("place_id", ids) : empty,
    // Settled already (a reload of Checkout's return page).
    sessionId && outcome === "none"
      ? admin.from("wallet_purchases").select("status").eq("consumer_id", userId).eq("stripe_checkout_session_id", sessionId).maybeSingle()
      : null,
    readByIds<{ id: string; status: string }>(admin, "wallet_gifts", "id, status", olderGiftIds),
  ]);
  if (doneRes?.data?.status === "paid") outcome = "already_paid";
  else if (doneRes?.data?.status === "expired") outcome = "expired";

  if (peopleRes.error) console.error(`[consumer-wallet-get] gift people read: ${peopleRes.error.message}`);
  if (giftEntriesRes.error) console.error(`[consumer-wallet-get] gift entries read: ${giftEntriesRes.error.message}`);
  const giftList = giftTickets(
    gifts,
    ((peopleRes.error ? [] : peopleRes.data) ?? []) as PersonRow[],
    ((giftEntriesRes.error ? [] : giftEntriesRes.data) ?? []) as GiftEntryRow[],
    userId,
  );

  // THE CATALOG STATUS (MESITA-5545): one per purchase and gift, from the
  // ticket catalog's mappers only. A failed older-gifts read leaves those
  // lines' status null; the money is unaffected.
  if (olderGiftsRes.error) console.error(`[consumer-wallet-get] older gifts read: ${olderGiftsRes.error.message}`);
  const olderGifts = olderGiftsRes.error ? [] : olderGiftsRes.data;
  const ticketStatuses = ticketStatusesOf(purchaseRows, [...gifts, ...olderGifts], entries, Date.now());

  if (!placesRes.ok) return json({ ok: false, error: placesRes.error }, 500);
  const places = placesRes.places;
  if (settingsRes.error) console.error(`[consumer-wallet-get] settings read: ${settingsRes.error.message}`);
  // via unknown: a template-string select widens `data` (as in payments-list-row.ts).
  const settingRows = ((settingsRes.error ? [] : settingsRes.data) ?? []) as unknown as Array<
    { place_id: string } & Partial<Record<PaymentKey, unknown>>
  >;
  const settingsById = new Map(settingRows.map((r) => [r.place_id, r]));
  // THE GREEN MARK (MESITA-3514): the list rows' rule, so a Wallet card
  // and a Home tile never disagree. A failed settings read reads as no row.
  for (const [id, place] of places) {
    place.mesita_pay = listRowMoney(settingsFromRow(settingsById.get(id) ?? null), charging?.has(id) ?? false).mesita_pay;
  }

  // THE OFFERS (MESITA-4262, Pato: "important to display offers inside
  // wallet too … a super important selling point"): each card's switching
  // offers, the list rows' rule (listRowMoney, the buying_paused kill
  // switch), never an off-sale voucher (guestSell). MESITA-4702: the Loyalty Card
  // carousel's green "Pay · N% Cashback" slide where Loyalty Cards is On;
  // MESITA-4766: only where credit is born.
  const credits = (id: string) => settingsFromRow(settingsById.get(id) ?? null).loyalty_cards === true;
  const cashbackOf = (id: string) => cashbackOffer(credits(id) && cashbackDefaults ? { ...cashbackDefaults } : undefined);
  const offersById = new Map(balances.map((b) => {
    const sell = moneyConfig.buying_paused
      ? []
      : listRowMoney(settingsFromRow(settingsById.get(b.place_id) ?? null), charging?.has(b.place_id) ?? false).sell;
    const guestOn = guestSell(sell);
    // THE BONUS WORDS (MESITA-6146): the card's Prepay slide prints the
    // server's one rounded percent per voucher, as the list rows send it.
    const bonus = voucherBonusFrom(cashbackDefaults);
    return [b.place_id, {
      sell: guestOn,
      voucher_pct: Object.fromEntries(guestOn.map((k) => [k, Math.round(voucherBonusBps(k, bonus) / 100)])),
      ...cashbackOf(b.place_id),
      preview_order: previewOrder,
    }];
  }));

  const cards = cardsRead ? await cardsRead : undefined;
  const payMethod = payMethodRead ? await payMethodRead : undefined;

  return json({
    ok: true,
    test_mode: !livemode,
    ...(cards === undefined ? {} : { cards }),
    ...(payMethod === undefined ? {} : { pay_method: payMethod }),
    balances: balances.map(({ place_id, ...b }) => ({
      place: places.get(place_id) ?? null,
      place_id,
      ...b,
      entries: b.entries.map((e) => ({
        ...withTicketStatus(e, ticketStatuses),
        ...lineVoucher(e.purchase_id ? voucherOf.get(e.purchase_id) : undefined, showSpecial),
        paid_with: (e.purchase_id ? paidWithOf.get(e.purchase_id) : undefined) ?? null,
      })),
      offers: offersById.get(place_id) ?? { sell: [] },
    })),
    sent_links: sentLinks.map((g) => ({
      gift_id: g.id,
      place_id: g.place_id,
      amount_cents: g.amount_cents,
      currency: g.currency,
      created_at: g.created_at,
      ticket_status: ticketStatuses.get(g.id) ?? null,
      // MESITA-4390: its link can be shown again (consumer-gift-link-get);
      // a link sent before then can only be taken back. Never the key itself.
      can_share: Boolean((g as GiftRow & { token_sealed?: string | null }).token_sealed),
    })),
    gifts: giftList.map((g) => ({ ...g, place: places.get(g.place_id) ?? null })),
    // MESITA-6776: Tickets › Vouchers' Processing and Failed rows.
    purchases: uncredited.map((p) => ({ ...p, place: places.get(p.place_id) ?? null })),
    // MESITA-7131: the guest's Refund tickets.
    refunds: refunds.map((r) => ({ ...r, place: places.get(r.place_id) ?? null })),
    can_send: sendingOn(moneyConfig, livemode),
    // MESITA-5655: the voucher ticket's two legal lines, the same
    // lines Buy Credits prints (consumer-vouchers-list),
    // so a saved wording reaches the ticket at the next read with no deploy.
    checkout_copy: guestCheckoutCopy(checkoutCopy),
    ...(outcome === undefined ? {} : { outcome }),
    ...(settling.length > 0 ? { settling: true, pending_purchases: settling } : {}),
  });
}
