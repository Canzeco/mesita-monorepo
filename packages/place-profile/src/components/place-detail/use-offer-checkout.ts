"use client";

import type { PlaceActions } from "../../actions";
import { usePlaceProfileLocale } from "../../i18n";
import { offerLockWord, offerReasonWord, placeCreditWords, RETIRED_VOUCHERS } from "../../lib/offers";
import { moneyState, type MoneyVoucherKey, NOT_YET_SELLABLE, type VoucherReason } from "../../money-state";
import { isCardExpired, pickPayCard, type PayCards } from "../../pay-cards";
import type { PlaceDetail } from "../../place-detail";
import { BASKET_MAX } from "./voucher-basket";

/** Who may buy what, once for the Offers page's vouchers. */
function offerRules(money: PlaceDetail["money"], locale?: string | null) {
  // A Google-only card has no money: every switch reads off.
  // Only `unavailable` is valid from this local call: the read strips
  // `pay_cards`, so its mesita_pay is not the server's.
  const state = moneyState(
    {
      // Loyalty Cards as the server says; a read without it is read as on,
      // so the server's own unavailable reasons stand.
      loyalty_cards: money?.loyalty_cards !== false,
      voucher_welcome: money?.vouchers.voucher_welcome === true,
      voucher_200: money?.vouchers.voucher_200 === true,
      voucher_1000: money?.vouchers.voucher_1000 === true,
      voucher_5000: money?.vouchers.voucher_5000 === true,
    },
    money ? { charges_enabled: money.charges_enabled } : null,
    null,
  );
  // What sells is the server's word (`sell`, with the kill switch and
  // the guest's own limits applied); a read without it sells nothing.
  const unavailable: Partial<Record<MoneyVoucherKey, VoucherReason>> = { ...state.unavailable };
  for (const k of state.sell) {
    if (!money?.sell.includes(k)) unavailable[k] = money?.unavailable[k] ?? "needs_account";
  }
  // IN TEST MODE NOTHING IS GREYED (Pato, MESITA-3334); live mode dims a row
  // not for sale.
  const dim = money?.test_mode !== true;
  // Buyable: the server sells it, in every mode (MESITA-4399): a voucher the
  // place switched off is never buyable, test mode or not, since the server
  // refuses every buy of it. Test mode still greys nothing (`dim`).
  const buyable = (k: MoneyVoucherKey) => {
    // Off sale (Welcome, Medium): never buyable, even by a `?voucher=` link.
    if (RETIRED_VOUCHERS.includes(k)) return false;
    if (money?.vouchers_on_sale === false) return false;
    // Nothing of it fits in the place's room (MESITA-5300).
    if (money?.stock?.[k]?.state === "sold_out") return false;
    // A parked voucher (NOT_YET_SELLABLE, none today) is shown but stays
    // locked; the server refuses the buy (MESITA-4220).
    if (NOT_YET_SELLABLE[k]) return false;
    return unavailable[k] === undefined;
  };
  // EVERY PACK, ALWAYS (Pato, 2026-12-02, MESITA-5439): a pack is never
  // hidden; a voucher not buyable reads blocked.
  // MESITA-5300: the stock word and how many fit (the basket cap otherwise).
  const soldOutAll = money?.vouchers_on_sale === false && money?.vouchers_paused === "limit";
  // MESITA-5744: no credit line has no stock to count, never Sold out.
  const noLine = money?.vouchers_on_sale === false && money?.vouchers_paused === "no_line";
  const stockOf = (k: MoneyVoucherKey): { state: "plenty" | "sold_out"; max_qty: number } | null =>
    soldOutAll ? { state: "sold_out", max_qty: 0 } : noLine ? null : (money?.stock?.[k] ?? null);
  const maxQty = (k: MoneyVoucherKey) => Math.min(BASKET_MAX[k], stockOf(k)?.max_qty ?? BASKET_MAX[k]);
  // Why a blocked offer is locked, in a word or two (MESITA-5439), the
  // phone's words too (lib/offers). A row the client locks while the server
  // sells it reads its client-side reason in the same words (MESITA-5719).
  // In the guest's language (MESITA-5923).
  const lockWord = (k: MoneyVoucherKey): string => offerLockWord(money, k, locale) ?? offerReasonWord(unavailable[k], locale);
  // The place's credit in one line (MESITA-5599); null draws no line.
  const creditLine = placeCreditWords(money?.place_credit, money?.currency ?? "mxn", locale);
  return { unavailable, dim, buyable, stockOf, maxQty, soldOutAll, lockWord, creditLine };
}

/** The reads the Offers page pays with: the rules, the catalog and the cards. */
export function useOfferCheckout(place: PlaceDetail, actions: PlaceActions | undefined) {
  const money = place.money;
  const locale = usePlaceProfileLocale();
  // The host is still asking list-vouchers and the place read carried no
  // offer: draw the rows, never a guess (MESITA-3388).
  const loading = actions?.vouchersLoading === true && !money;
  const rules = offerRules(money, locale);
  const catalog = money?.catalog ?? {};
  const currency = money?.currency ?? "mxn";
  const live = Boolean(actions?.onBuyVoucher);
  const buying = actions?.buyingVoucher != null;
  const payCards: PayCards | undefined = actions?.payCards;
  const readyCards = payCards?.state === "ready" ? payCards.cards : null;
  // The remembered card while it is saved and not expired, else the first
  // usable one (MESITA-7094): an expired remembered card never leaves none.
  const payCardId = readyCards ? pickPayCard(readyCards, actions?.payCardId ?? null) : null;
  const payCard = readyCards?.find((c) => c.id === payCardId) ?? null;
  // Change steps to the next usable card (MESITA-4150).
  const usableCards = readyCards?.filter((c) => !isCardExpired(c)) ?? [];
  const nextCard = () => {
    if (usableCards.length < 2) return;
    const at = usableCards.findIndex((c) => c.id === payCard?.id);
    actions?.onSelectPayCard?.(usableCards[(at + 1) % usableCards.length].id);
  };
  // Signed out: no balance and no cards were read (MESITA-4224, D6).
  const signedOut = live && money != null && money.balance === null && payCards === undefined;
  return {
    loading,
    ...rules,
    // WHOSE CREDIT (Pato, 2026-12-06, MESITA-6219, D5): "<Place> has
    // MX$14,664 left to sell", never read as the guest's own.
    creditLine: placeCreditWords(money?.place_credit, currency, locale, place.name),
    catalog,
    currency,
    live,
    buying,
    payCards,
    readyCards,
    payCard,
    canChange: usableCards.length > 1,
    nextCard,
    signedOut,
    needsCard: !signedOut && payCards?.state === "ready" && payCard === null,
  };
}

export type Checkout = ReturnType<typeof useOfferCheckout> & { notice?: string | null };
