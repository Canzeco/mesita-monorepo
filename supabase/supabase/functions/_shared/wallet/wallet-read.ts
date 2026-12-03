// The signed-in guest's Wallet in one read: settle open purchases, balances,
// gifts, places, offers and (with_cards) saved cards
// (consumer-web-get-wallet, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type CashbackRates, readCashbackRatesMany, readPreviewOrder } from "./cashback.ts";
import { errorMessage } from "../core/errors.ts";
import { cashbackOffer, chargesEnabledByPlace, listRowMoney, type PaymentKey, SETTINGS_COLUMNS, settingsFromRow } from "../business/payments.ts";
import { readMoneyConfig, sendingOn } from "./money-config.ts";
import { readPins, withPins } from "./loyalty-cards.ts";
import { MONEY_CURRENCY } from "./money.ts";
import {
  balanceKey,
  balancesOf,
  type Entry,
  type OpenPurchase,
  readWalletPlaces,
  settleAll,
  type SettleOutcome,
} from "./wallet.ts";
import { readPayMethod, readSavedCards } from "./cards.ts";
import { withGuestOffers } from "./vouchers.ts";
import { type GiftEntryRow, giftPeopleIds, type GiftRow, giftTickets, type PersonRow } from "./wallet-gifts.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";

/** How long one read waits on Stripe for every open purchase together. */
const SETTLE_BUDGET_MS = 3000;

/** The Wallet's one answer for `userId`; `sessionId` is Checkout's return. */
export async function readWallet(
  admin: SupabaseClient,
  userId: string,
  input: { sessionId: string | null; withCards: boolean },
): Promise<Response> {
  const { sessionId } = input;

  const livemode = paymentsLivemode();
  // Started first, awaited last: Stripe's card list runs beside the reads.
  const cardsRead = input.withCards ? readSavedCards(admin, userId, livemode) : null;
  const payMethodRead = input.withCards ? readPayMethod(admin, userId) : null;

  // ── Settle what is still open ──────────────────────────────────────────
  const { data: open, error: openErr } = await admin
    .from("wallet_purchases")
    .select("id, stripe_checkout_session_id, stripe_account_id, created_at, voucher, stripe_payment_intent_id")
    .eq("consumer_id", userId)
    .eq("livemode", livemode)
    .in("status", ["opening", "open"])
    .order("created_at", { ascending: true })
    .limit(20);
  if (openErr) return json({ ok: false, error: `purchases: ${openErr.message}` }, 500);

  let outcome: SettleOutcome | "none" | undefined = sessionId ? "none" : undefined;
  let settling: string[] = [];
  const key = paymentsStripeKey();
  const purchases = (open ?? []) as OpenPurchase[];
  if (key && purchases.length > 0) {
    const res = await settleAll(admin, stripeClient(key), purchases, Date.now(), SETTLE_BUDGET_MS);
    settling = res.settling;
    if (sessionId) {
      const mine = purchases.find((p) => p.stripe_checkout_session_id === sessionId);
      if (mine) outcome = res.outcomes.get(mine.id) ?? "pending";
    }
  }
  if (sessionId && outcome === "none") {
    // Settled already (a reload of the return page).
    const { data: done } = await admin
      .from("wallet_purchases")
      .select("status")
      .eq("consumer_id", userId)
      .eq("stripe_checkout_session_id", sessionId)
      .maybeSingle();
    if (done?.status === "paid") outcome = "already_paid";
    else if (done?.status === "expired") outcome = "expired";
  }

  // ── Balances ───────────────────────────────────────────────────────────
  const { data: rows, error: entriesErr } = await admin
    .from("wallet_entries")
    .select("place_id, kind, amount_cents, currency, created_at, available_at, payment_id, purchase_id, gift_id, reason")
    .eq("consumer_id", userId)
    .eq("livemode", livemode)
    .order("created_at", { ascending: false })
    .limit(1000); // newest 1000 across places; a heavy guest's oldest history can stop short (MESITA-3750)
  if (entriesErr) return json({ ok: false, error: `entries: ${entriesErr.message}` }, 500);
  const { data: sums, error: sumsErr } = await admin.rpc("wallet_balances", {
    p_consumer_id: userId,
    p_livemode: livemode,
  });
  if (sumsErr) return json({ ok: false, error: `balances: ${sumsErr.message}` }, 500);
  const spendable = new Map<string, number>();
  for (const r of (sums ?? []) as Array<{ place_id: string; currency: string; spendable_cents: number }>) {
    spendable.set(balanceKey(r.place_id, r.currency), r.spendable_cents);
  }
  const entries = (rows ?? []) as Entry[];
  // What each refunded purchase gave back to the card (MESITA-4915).
  const { data: refundRows, error: refundErr } = await admin
    .from("wallet_purchases")
    .select("id, refunded_cents")
    .eq("consumer_id", userId)
    .eq("livemode", livemode)
    .gt("refunded_cents", 0)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (refundErr) return json({ ok: false, error: `refunds: ${refundErr.message}` }, 500);
  const refunded = new Map(((refundRows ?? []) as Array<{ id: string; refunded_cents: number }>).map((r) => [r.id, r.refunded_cents]));
  // PINNED LOYALTY CARDS (MESITA-3582): a place the guest added by hand with
  // no entries reads as a $0 card after the ones holding money, never twice.
  const pinsRes = await readPins(admin, userId);
  if (!pinsRes.ok) return json({ ok: false, error: pinsRes.error }, 500);
  const balances = withPins(balancesOf(entries, Date.now(), spendable, refunded), pinsRes.pins, MONEY_CURRENCY);

  // EVERY GIFT SENT OR RECEIVED (MESITA-4036): Tickets' one Gifts list,
  // sender on the left, receiver on the right. The open ones the guest sent
  // are also the credit links (MESITA-3292), whose gift_out already took the
  // credit off the balances above.
  const [{ data: giftRows, error: giftErr }, moneyConfig] = await Promise.all([
    admin
      .from("wallet_gifts")
      .select("id, sender_id, recipient_id, place_id, amount_cents, currency, status, created_at, claimed_at, taken_back_at, token_sealed")
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .eq("livemode", livemode)
      .order("created_at", { ascending: false })
      .limit(100),
    readMoneyConfig(admin),
  ]);
  if (giftErr) return json({ ok: false, error: `gifts: ${giftErr.message}` }, 500);
  const gifts = (giftRows ?? []) as GiftRow[];
  const sentLinks = gifts.filter((g) => g.sender_id === userId && g.status === "open").slice(0, 50);
  // The people and the guest's own ledger lines behind them. A failed read
  // only blanks names and entry links; the money is unaffected.
  const giftIds = gifts.map((g) => g.id);
  const [peopleRes, giftEntriesRes] = giftIds.length === 0
    ? [{ data: [], error: null }, { data: [], error: null }]
    : await Promise.all([
      admin.from("consumers").select("id, first_name, avatar_url").in("id", giftPeopleIds(gifts)),
      admin.from("wallet_entries").select("gift_id, kind, created_at, available_at").eq("consumer_id", userId).in("gift_id", giftIds),
    ]);
  if (peopleRes.error) console.error(`[consumer-web-get-wallet] gift people read: ${peopleRes.error.message}`);
  if (giftEntriesRes.error) console.error(`[consumer-web-get-wallet] gift entries read: ${giftEntriesRes.error.message}`);
  const giftList = giftTickets(
    gifts,
    ((peopleRes.error ? [] : peopleRes.data) ?? []) as PersonRow[],
    ((giftEntriesRes.error ? [] : giftEntriesRes.data) ?? []) as GiftEntryRow[],
    userId,
  );

  const ids = [
    ...new Set([...balances.map((b) => b.place_id), ...gifts.map((g) => g.place_id)]),
  ];
  const [placesRes, charging, settingsRes] = await Promise.all([
    readWalletPlaces(admin, ids),
    chargesEnabledByPlace(admin, ids, livemode),
    ids.length > 0
      ? admin.from("place_payment_settings").select(`place_id, ${SETTINGS_COLUMNS}`).in("place_id", ids)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (!placesRes.ok) return json({ ok: false, error: placesRes.error }, 500);
  const places = placesRes.places;
  if (settingsRes.error) console.error(`[consumer-web-get-wallet] settings read: ${settingsRes.error.message}`);
  // via unknown: a template-string select widens `data` (as in payments.ts).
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
  // offers, the list rows' rule (withVouchersUpTo's listRowMoney, the
  // buying_paused kill switch). ONLY WHAT THIS GUEST CAN BUY (Pato,
  // 2026-11-21, MESITA-4611: "in the carousel only display enabled offers for
  // that specific user, not all the offers"): withGuestOffers (MESITA-4207)
  // drops a used Welcome and what else this guest cannot buy. A failed guest read keeps the place's
  // list (withGuestOffers logs it).
  // MESITA-4702: the Loyalty Card carousel's green "Pay · N% Cashback"
  // slide: each place's highest cashback line where Loyalty Cards is On. A
  // failed read shows no cashback slide rather than a wrong rate.
  const credits = (id: string) => settingsFromRow(settingsById.get(id) ?? null).loyalty_cards === true;
  const cashbackRates = await readCashbackRatesMany(admin, balances.map((b) => b.place_id)).catch((err) => {
    console.error("[consumer-web-get-wallet] cashback", errorMessage(err));
    return new Map<string, CashbackRates>();
  });
  // MESITA-4766: the lines, as list rows read them, only where credit is born.
  const cashbackOf = (id: string) => cashbackOffer(credits(id) ? cashbackRates.get(id) : undefined);
  // MESITA-5158: Admin › Offers' preview order, so the Wallet's preview
  // picks the same voucher as Home (never throws).
  const previewOrder = await readPreviewOrder(admin);
  const offerRows = await withGuestOffers(
    admin,
    userId,
    balances.map((b) => ({
      id: b.place_id,
      offers: {
        sell: moneyConfig.buying_paused
          ? []
          : listRowMoney(settingsFromRow(settingsById.get(b.place_id) ?? null), charging?.has(b.place_id) ?? false).sell,
        ...cashbackOf(b.place_id),
        preview_order: previewOrder,
      },
    })),
  );
  const offersById = new Map(offerRows.map((r) => [r.id, r.offers]));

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
      offers: offersById.get(place_id) ?? { sell: [] },
    })),
    sent_links: sentLinks.map((g) => ({
      gift_id: g.id,
      place_id: g.place_id,
      amount_cents: g.amount_cents,
      currency: g.currency,
      created_at: g.created_at,
      // MESITA-4390: its link can be shown again (consumer-web-get-gift-link);
      // a link sent before then can only be taken back. Never the key itself.
      can_share: Boolean((g as GiftRow & { token_sealed?: string | null }).token_sealed),
    })),
    gifts: giftList.map((g) => ({ ...g, place: places.get(g.place_id) ?? null })),
    can_send: sendingOn(moneyConfig, livemode),
    ...(outcome === undefined ? {} : { outcome }),
    ...(settling.length > 0 ? { settling: true, pending_purchases: settling } : {}),
  });
}
