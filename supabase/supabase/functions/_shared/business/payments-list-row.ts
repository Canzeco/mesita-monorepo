// Business › Payments: the money fields of a list row (withVouchersUpTo), read in
// batches for a whole page (MESITA-3312, MESITA-5303). Split from payments.ts (MESITA-7042).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readCapabilities } from "../core/capabilities.ts";
import { moneyState, type MoneyVoucherKey, previewVoucher } from "../wallet/money-state.ts";
import { readMoneyConfig } from "../wallet/money-config.ts";
import { type CashbackRates, type PreviewOrderKey, readCashbackRatesMany, readPreviewOrder, readVoucherPrices, voucherBonusFrom } from "../wallet/cashback.ts";
import { errorMessage } from "../core/errors.ts";
import { type VoucherBonusBps, voucherBonusBps, voucherBonusCents, voucherPriceCents, vouchersUpToPct } from "../wallet/money.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { roomPause } from "../wallet/credit-room.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { type PaymentKey, type PaymentSettings, SETTINGS_COLUMNS, settingsFromRow } from "./payments-settings.ts";
import { chargesEnabledByPlace } from "./payments-stripe-state.ts";
import { bidTopPct } from "../places/bid-bonus.ts";

/** One place's room under its Credits Limit, as place_credit_room_batch
 *  answers it: `limitCents` null = no room at all (fail closed, as
 *  overCreditLimit in voucher-open.ts). */
export type CreditRoomRow = { currency: string; outstandingCents: number; limitCents: number | null };

/** Every requested place's Credits Limit room, in one call
 *  (place_credit_room_batch, MESITA-5303): the batched twin of
 *  readCreditRoom (_shared/wallet/vouchers.ts), which reads one place with two
 *  RPCs (place_credit_limit, wallet_place_outstanding) — too many for a
 *  page of up to ID_CHUNK rows. `null` when the read fails, so a caller
 *  reads every place's room as absent (vouchersFitRoom then reads "room
 *  enough", the same as a single-place failure does). */
export async function creditRoomByPlace(
  admin: SupabaseClient,
  ids: string[],
  livemode: boolean,
): Promise<Map<string, CreditRoomRow> | null> {
  const out = new Map<string, CreditRoomRow>();
  if (ids.length === 0) return out;
  try {
    const { data, error } = await admin.rpc("place_credit_room_batch", { p_place_ids: ids, p_livemode: livemode });
    if (error) {
      console.error(`[payments] credit_room_read_failed (${ids.length} ids): ${error.message}`);
      return null;
    }
    for (const row of (data ?? []) as { place_id: string; currency: string; outstanding_cents: number; limit_cents: number | null }[]) {
      out.set(row.place_id, { currency: row.currency, outstandingCents: Number(row.outstanding_cents), limitCents: row.limit_cents === null ? null : Number(row.limit_cents) });
    }
    return out;
  } catch (err) {
    console.error(`[payments] credit_room_read_failed (${ids.length} ids): ${errorMessage(err)}`);
    return null;
  }
}

/** Would this place's cheapest voucher on sale still fit under its Credits
 *  Limit room? The offer read's own rule, roomPause (_shared/wallet/credit-room.ts,
 *  what vouchersOnSale asks; same cost overCreditLimit counts: price + bonus):
 *  a place with no live credit line (MESITA-5744) or its credit used up does
 *  not. `room` absent reads as room enough, same as a failed single-place
 *  read (readCreditRoom). */
export function vouchersFitRoom(
  room: CreditRoomRow | undefined,
  sell: readonly MoneyVoucherKey[],
  bonus?: VoucherBonusBps | null,
): boolean {
  if (!room) return true;
  const credits = sell.map((k) => (voucherPriceCents(k, room.currency, bonus?.prices) ?? 0) + voucherBonusCents(k, room.currency, bonus));
  return roomPause(room, credits.length ? Math.min(...credits) : 0) === null;
}

/** THE OFFER BUTTON'S SLIDES (MESITA-3467, Pato: "a carousel of offers ...
 *  whatever offers the place is offering"): the vouchers the place sells
 *  now, in moneyState's words. */
/** MESITA-4702: cashback_pct is the place's highest cashback line where
 *  Loyalty Cards is On (null = none earned); cashback_flat says every line
 *  is that rate. The carousel's green "Pay · Up to N% Cashback" slide. */
/** ONE LINE SINCE MESITA-5124: cashback_pct and returning_pct are the place's
 *  one Cashback rate (null = none), cashback_flat is true wherever there is
 *  one; the two are kept for older guest apps. The VIP two left with VIP (MESITA-5455). */
export type ListRowOffers = {
  sell: MoneyVoucherKey[];
  cashback_pct: number | null;
  cashback_flat: boolean;
  returning_pct: number | null;
  /** MESITA-4764: each voucher sold here and its bonus in whole percent (the
   *  package's: Small 5, Medium 10, Big 20 since MESITA-8092). */
  voucher_pct: Partial<Record<MoneyVoucherKey, number>>;
  /** MESITA-6779: what each voucher sold here costs, in the place's currency.
   *  Absent when the stored prices or the place's currency were not read: the
   *  row then prints the bonus alone, never a guessed price. */
  voucher_cents?: Partial<Record<MoneyVoucherKey, number>>;
  /** MESITA-5158: Admin › Offers' preview order, for the client's
   *  previewVoucherOf. Absent: fixed. */
  preview_order?: PreviewOrderKey[];
  /** MESITA-7659: the bonus a bid starts at, in whole percent, where the
   *  place takes bids (the `bids` flag on and place_settings.bids on, the
   *  place read's rule). Absent: no Bid Bonus button on the card. */
  bid_pct?: number;
};
/** A row with nothing on offer. */
export const NO_LIST_ROW_OFFERS: ListRowOffers = { sell: [], cashback_pct: 0, cashback_flat: false, returning_pct: null, voucher_pct: {} };

/** A place's visit lines as list rows read them (MESITA-4702, MESITA-4766).
 *  MESITA-5145: Cashback is off in the MVP, so no row offers it: cashback_pct
 *  is 0 and every line null whatever the rates (the fields stay for older
 *  app builds; a later cleanup drops them). */
export function cashbackOffer(_r?: CashbackRates | undefined | null): Pick<ListRowOffers, "cashback_pct" | "cashback_flat" | "returning_pct"> {
  return {
    cashback_pct: 0,
    cashback_flat: false,
    returning_pct: null,
  };
}

/** THE HOME TILE'S VOUCHER LINE (MESITA-3312, Pato: "if the place offers
 *  voucher, draw the ... voucher icon at the bottom of the buttons") AND
 *  THE MESITA PAY MARK (MESITA-3321, Pato: "if the product is mesita pay
 *  ... put an extra icon in green"): on each row of a page,
 *  `vouchers_up_to_pct`, the best bonus among the vouchers moneyState says
 *  the place sells now, or null, `mesita_pay`, moneyState's mark
 *  (MESITA-3408), and `offers`, the offer button's slides (MESITA-3467). Batched reads for the whole page (the switches, the
 *  accounts by id and, MESITA-5303, the Credits Limit room by id), never one
 *  per tile; a failed settings read reads as no row (nothing for sale; the
 *  mark follows the account), is logged, and the page still answers. */
export async function withVouchersUpTo<T extends { id: string }>(
  admin: SupabaseClient | null,
  places: T[],
): Promise<ListRow<T>[]> {
  // The account read is one URL. The wallet list is the whole catalog
  // (MESITA-4986), so a long page is read a chunk at a time.
  if (places.length > ID_CHUNK) {
    const out: ListRow<T>[] = [];
    for (const some of chunked(places, ID_CHUNK)) out.push(...await withVouchersUpTo(admin, some));
    return out;
  }
  const ids = places.map((p) => p.id);
  if (ids.length === 0) return [];
  // No admin client (a run with no service key): nothing for sale, no line.
  if (!admin) return places.map((p) => ({ ...p, vouchers_up_to_pct: null, mesita_pay: false, vouchers_on_sale: false, preview_voucher: null, offers: NO_LIST_ROW_OFFERS }));
  // One list page of ids, so no chunking. The account read is the shared
  // in-mode rule (MESITA-3394); a failed read reads as no Pay, as before.
  // BUYING PAUSED SELLS NOTHING (autoplan eng E3, MESITA-4207): the admin
  // console's kill switch empties every row's offers, as offerFrom does.
  const [settingsRes, charging, config, previewOrder, room, rates, prices, bidPct, caps] = await Promise.all([
    admin.from("place_settings").select(`place_id, ${SETTINGS_COLUMNS}`).in("place_id", ids),
    chargesEnabledByPlace(admin, ids, paymentsLivemode()),
    readMoneyConfig(admin),
    // Never throws: a failed read is the fixed order (MESITA-5158).
    readPreviewOrder(admin),
    // MESITA-5303: every row's Credits Limit room, one call for the whole
    // page (place_credit_room_batch), not the Offers page's two RPCs per
    // place. A failed read (null) reads as room enough below, same as the
    // single-place path on its own read failure.
    creditRoomByPlace(admin, ids, paymentsLivemode()),
    // MESITA-4702: the visit lines of every place, shown only where credit
    // can be born. A failed read shows no visit slide rather than a wrong
    // rate. Read beside the rest (MESITA-5504; it waited for them).
    readCashbackRatesMany(admin, ids).catch((err) => {
      console.error("[payments] cashback_read_failed", errorMessage(err));
      return new Map<string, CashbackRates>();
    }),
    // MESITA-5551: the stored prices, for the room check and (MESITA-6779)
    // the price a Buy Credits row prints. A failed read checks the room at the
    // code's prices and prints none, rather than fail the page; the buy door
    // reads them again and refuses.
    readVoucherPrices(admin).catch((err) => {
      console.error("[payments] voucher_prices_read_failed", errorMessage(err));
      return null;
    }),
    // MESITA-7659: the card's Bid Bonus percent, one read for the page; null
    // (the flag off, a failed read) draws no Bid button. Never throws.
    bidTopPct(admin),
    // Admin console › Capabilities (MESITA-7700); a failed read is the defaults.
    readCapabilities(admin),
  ]);
  // A HIDDEN PRODUCT IS ON NO CARD (MESITA-7700): Premier off, no tier on the
  // row (no seal, no Premier mark); Payments off, the row of a place that
  // sells nothing (no percent pill, no bonus button, no Pay mark).
  if (!caps.premier) places = places.map((p) => "boost_tier" in p ? { ...p, boost_tier: 0 } : p);
  if (!caps.payments) return places.map((p) => ({ ...p, vouchers_up_to_pct: null, mesita_pay: false, vouchers_on_sale: false, preview_voucher: null, offers: NO_LIST_ROW_OFFERS }));
  if (settingsRes.error) {
    console.error("[payments] settings_read_failed", JSON.stringify({ code: settingsRes.error.code, message: settingsRes.error.message, places: ids.length }));
  }
  // via unknown: a template-string select widens `data` to supabase-js's
  // GenericStringError union, as in get-place.
  const settingRows = (settingsRes.error ? [] : settingsRes.data ?? []) as unknown as ({ place_id: string } & Partial<Record<PaymentKey, unknown>>)[];
  const settings = new Map<string, PaymentSettings>();
  for (const row of settingRows) settings.set(row.place_id, settingsFromRow(row));
  // The stored switch itself, on only when it is `true` (placeTakesBids and
  // wallet_bid_open's coalesce(s.bids, false)): a card never offers a bid
  // the place screen would not.
  const takesBids = new Set(settingRows.filter((row) => row.bids === true).map((row) => row.place_id));
  const charges = charging ?? new Set<string>();
  return places.map((p) => {
    const money = listRowMoney(settings.get(p.id), charges.has(p.id));
    const sell = config.buying_paused ? [] : money.sell;
    const all = rates.get(p.id);
    // MESITA-5134: Cashback is its own switch (loyalty_cards); a voucher's
    // bonus is the package's wherever that voucher sells.
    const credits = settings.get(p.id)?.loyalty_cards === true;
    const cashback = cashbackOffer(credits ? all : undefined);
    const bonus = voucherBonusFrom(all, prices);
    // ONE ROUNDED PERCENT (MESITA-6146): the place screen's row rounds a catalog
    // line's bonus over its price, so a floor here read 12% on Home where the
    // place screen read 13% for 12.5%. Both round.
    const voucher_pct = Object.fromEntries(sell.map((k) => [k, Math.round(voucherBonusBps(k, bonus) / 100)]));
    const currency = room?.get(p.id)?.currency;
    const cents = prices && currency
      ? sell.flatMap((k) => {
        const price = voucherPriceCents(k, currency, prices);
        return price ? [[k, price] as const] : [];
      })
      : [];
    const voucher_cents = cents.length > 0 ? { voucher_cents: Object.fromEntries(cents) as ListRowOffers["voucher_cents"] } : {};
    return {
      ...p,
      vouchers_up_to_pct: vouchersUpToPct(sell, bonus),
      mesita_pay: money.mesita_pay,
      // MESITA-5134/5303: the one Prepay flag (a voucher switched on, Stripe
      // charging, not paused, and — since MESITA-5303 — the cheapest voucher
      // on sale still fits the place's Credits Limit room, the same gate
      // the Offers page reads (vouchersOnSale in _shared/wallet/vouchers.ts), from
      // the one batched room read above rather than one RPC pair per row.
      vouchers_on_sale: !config.buying_paused && money.vouchers_on_sale && vouchersFitRoom(room?.get(p.id), sell, bonus),
      preview_voucher: config.buying_paused ? null : previewVoucher(sell),
      offers: { sell, ...cashback, voucher_pct, ...voucher_cents, preview_order: previewOrder, ...listRowBid(takesBids.has(p.id), bidPct) },
    };
  });
}

/** A row's Bid Bonus (MESITA-7659), pure: the top bid bonus where the place
 *  takes bids and a bonus was read; else nothing, so no button. */
export function listRowBid(takesBids: boolean, bidPct: number | null): Pick<ListRowOffers, "bid_pct"> {
  return takesBids && bidPct !== null && bidPct > 0 ? { bid_pct: bidPct } : {};
}

/** A list row with its money fields (withVouchersUpTo). */
type ListRow<T> = T & {
  vouchers_up_to_pct: number | null;
  mesita_pay: boolean;
  vouchers_on_sale: boolean;
  /** The one voucher a preview shows (PREVIEW_ORDER's first on sale), or null. */
  preview_voucher: MoneyVoucherKey | null;
  offers: ListRowOffers;
};

/** One list row's money, pure: what sells and whether the mark shows. A
 *  place with no settings row reads as `settingsFromRow(null)`. */
export function listRowMoney(
  settings: PaymentSettings | undefined,
  charges: boolean,
): { sell: MoneyVoucherKey[]; mesita_pay: boolean; vouchers_on_sale: boolean } {
  const state = moneyState(settings ?? settingsFromRow(null), charges ? { charges_enabled: true } : null, null);
  return { sell: state.sell, mesita_pay: state.mesita_pay, vouchers_on_sale: state.vouchers_on_sale };
}
