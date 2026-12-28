"use client";

import { useEffect, useRef, useState } from "react";
import type { PlaceActions } from "../../actions";
import { usePlaceProfileLocale, usePlaceProfileT } from "../../i18n";
import { limitReopenLine } from "../../lib/limit-reopen";
import { checkoutLines, creditsHelp, creditsOwedBy } from "../../lib/credits-help";
import { STANDARD_VOUCHER_KEYS, type StandardVoucherKey } from "../../money-state";
import type { PlaceDetail } from "../../place-detail";
import { capabilityOn } from "../../capabilities";
import { BasketReceipt } from "./basket-receipt";
import { ConfirmPay, PlaceFull } from "./offer-dialogs";
import { PrepaySection } from "./prepay-section";
import { useOfferCheckout } from "./use-offer-checkout";
import { type Basket, basketItems, basketTotals, listedProducts, type ReceiptLine, type Receipt } from "./voucher-basket";
import { pesos } from "./voucher-money";

export { CreditsHowItWorks } from "./offers-how-it-works";
export { basketItems } from "./voucher-basket";
export { payGetAmounts, pesos, readyClock } from "./voucher-money";

// THE PREPAYMENT OFFERS: ONE ROW PER PACK AND ONE PAY BAR. The packs are the
// server's voucher catalog (VOUCHER_CATALOG), Small, Medium and Big today
// (voucher-basket.ts), one row each in one list. A row reads "Pay $X", what
// is ready now and what lands later, with the bonus percent in a black
// square; the guest picks one row and the one Pay bar under the list buys it
// (ConfirmPay, then the receipt). What the guest pays is credit at once and
// the bonus lands after the wait the catalog line names (bonusAfterSec).
//
// Every row is always there, so the page never reads as empty and never
// pretends: a voucher this place sells is lit, and one it does not (the
// owner's switch off, no Stripe account, not sellable by any wave yet, or
// sales paused) is dimmed with one word and a lock. The server decides which
// is which: `place.money.sell` from consumer-vouchers-list (moneyState's twin
// plus the kill switch and the guest's own limits); a read with no `sell` (a
// Google-only card) falls back to moneyState alone, with nothing for sale.
// The numbers on a row are the server's catalog line; voucher-money.ts
// formats cents and never adds. The TestBand (components/TestBand.tsx,
// exported for the Business console) is not drawn here.
//
// The files of the Offers page: this pane (the pick, the charge, the
// receipt's copy), voucher-basket.ts (the packs and the basket),
// voucher-money.ts (the money words), use-offer-checkout.ts (who may buy
// what, and the card), prepay-section.tsx (the rows and the pay bar),
// offers-how-it-works.tsx (the (i) windows), offer-dialogs.tsx (Confirm and
// Full) and basket-receipt.tsx.
//
// decision: the marks carry colour on an achromatic screen (MESITA-2636): a
// voucher is a product with its own face, as a brand's logo is, and the same
// face the owner sees on Payments.

/** THE OFFERS PAGE IS A SHOP (MESITA-4647, MESITA-5584): one row picked at a
 *  time, one sticky Pay bar that charges once with the saved card, and a
 *  receipt in place of the list after. Nothing is stored before the card
 *  charge answers: the pick lives in this component. `pick` preselects one
 *  voucher (a link) when it is buyable. The screen sends a basket of one
 *  line of one; the server's basket still takes many lines and keeps its
 *  caps (basketItems, BASKET_MAX). The page is the vouchers alone, with no
 *  tabs (MESITA-5169): Pay Bill lives on the Pay tab. */
export function VouchersPane(props: { place: PlaceDetail; actions?: PlaceActions; pick?: string | null }) {
  // MESITA-7700: with Payments off the page draws nothing and reads nothing.
  if (!capabilityOn(props.place, "payments")) return null;
  return <VouchersShop {...props} />;
}

function VouchersShop({
  place,
  actions,
  pick,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
  pick?: string | null;
}) {
  const onLoad = actions?.onLoadVouchers;
  useEffect(() => {
    onLoad?.();
  }, [onLoad]);

  const co = useOfferCheckout(place, actions);
  // THE TWO LEGAL LINES (MESITA-5655): the stored wording, in the guest's
  // language; the fallback only for an answer without them.
  const locale = usePlaceProfileLocale();
  const legal = checkoutLines(place.money?.checkout_copy, locale);
  const t = usePlaceProfileT();
  const { loading, buyable, catalog, currency } = co;
  // The one line a refused buy leaves on the list (price_changed,
  // a bank that said no, today's limit); the basket stays.
  const [notice, setNotice] = useState<string | null>(null);
  // ONE ROW AT A TIME (MESITA-5584): the guest's own pick; until the first
  // tap (undefined), an asked voucher is the pick. Null after a purchase.
  const [picked, setPicked] = useState<StandardVoucherKey | null | undefined>(undefined);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [full, setFull] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const paying = useRef(false);
  const [payingNow, setPayingNow] = useState(false);
  const opened = useRef(new Set<StandardVoucherKey>());
  const asked = !loading && pick && (STANDARD_VOUCHER_KEYS as readonly string[]).includes(pick) && buyable(pick as StandardVoucherKey) ? (pick as StandardVoucherKey) : null;
  // A PACK IS PICKED ON OPEN (Pato, 2026-12-06, MESITA-6219, D7): the
  // largest that can be bought (Big, then Medium, then Small);
  // the button always reads a real price. The confirmation still stands
  // before any charge (MESITA-5354).
  const opener = (["voucher_5000", "voucher_1000", "voucher_200"] as const).find((k) => !loading && co.live && buyable(k) && co.maxQty(k) >= 1) ?? null;
  const selected = picked !== undefined ? picked : (asked ?? opener);
  // The screen's basket is one line of one; the server's basket (many lines,
  // its own caps) is untouched (decision, MESITA-5584).
  const basket: Basket = selected ? { [selected]: 1 } : {};
  const items = basketItems(basket, (k) => !loading && buyable(k), catalog);
  const count = items.reduce((n, i) => n + i.qty, 0);
  const totals = basketTotals(items, catalog);
  // Locked while a charge is out (MESITA-4647): the basket a card answers for
  // is the basket on screen.
  const locked = co.buying || payingNow;

  const select = (k: StandardVoucherKey) => {
    // Locked while a charge is out; nothing of it fits (MESITA-5300).
    if (locked || !buyable(k) || co.maxQty(k) < 1) return;
    // OFFER EVENTS BASELINE (MESITA-4375): offer_sheet_opened is the first
    // pick of each voucher, with whether a saved card is ready.
    if (!opened.current.has(k)) {
      opened.current.add(k);
      actions?.onOfferOpened?.(k, co.payCard !== null);
    }
    setPicked(k);
  };

  const pay = async () => {
    if (!co.live || items.length === 0 || totals === null || locked || paying.current) return;
    // No card yet: Add a card, a modal; the basket stays, the guest taps Pay again.
    if (co.needsCard && actions?.onAddPayCard) {
      actions.onAddPayCard();
      return;
    }
    // THE COPY AT PAY (MESITA-4647): the receipt is built from what was sent.
    const sent = items.map((i) => ({ ...i }));
    const sentTotals = totals;
    const card = co.payCard;
    const lines: ReceiptLine[] = sent.map((i) => {
      const p = listedProducts().find((x) => x.key === i.voucher)!;
      const line = catalog[p.key]!;
      return { key: p.key, short: t(p.name), qty: i.qty, pay: pesos(line.price_cents * i.qty, currency) };
    });
    paying.current = true;
    setPayingNow(true);
    try {
      setNotice(null);
      const out = await actions?.onBuyVoucher?.(sent, co.signedOut ? null : card?.id ?? null);
      if (out === "full") setFull(true);
      if (out === "price_changed") setNotice(t("priceChanged"));
      if (out === "bank_declined") setNotice(t("bankDeclined"));
      // MESITA-5760: the guest's purchases reached the limit; MESITA-5896:
      // the line says when buying opens again.
      if (out === "daily_limit") setNotice(t("dailyLimit"));
      if (typeof out === "object" && out.kind === "daily_limit") {
        const line = limitReopenLine(out.retryAt, Date.now(), locale);
        setNotice(t(line.key, line.values));
      }
      if (out !== "paid" && out !== "processing") return;
      setReceipt({
        outcome: out,
        lines,
        pay: pesos(sentTotals.price, currency),
        bonus: sentTotals.bonus > 0 ? pesos(sentTotals.bonus, currency) : null,
        get: pesos(sentTotals.credit, currency),
        readyAt: new Date(Date.now() + sentTotals.wait * 1000).toISOString(),
        waitSec: sentTotals.wait,
        priceCents: sentTotals.price,
        bonusCents: sentTotals.bonus,
        currency,
        card,
        at: new Date().toISOString(),
      });
      setPicked(undefined);
    } finally {
      paying.current = false;
      setPayingNow(false);
    }
  };

  // The receipt replaces the page body (MESITA-4710); its Done
  // keeps the host's return rules.
  if (receipt) return <BasketReceipt receipt={receipt} timeZone={place.timezone || null} onDone={() => (actions?.onOffersDone ? actions.onOffersDone() : setReceipt(null))} />;

  // EVERY ROW, ALWAYS (MESITA-5439): while list-vouchers is still loading
  // every row is a grey bone.
  const products = listedProducts();

  return (
    // THE VOUCHERS ON WHITE (MESITA-4727), the bar at the bottom (MESITA-4710).
    <div className="-mx-4 flex flex-1 shrink-0 flex-col pb-4" data-promos-page>
      <div className="flex flex-1 shrink-0 flex-col gap-3 px-4" data-offers-panel>
          <PrepaySection
            products={products}
            co={{ ...co, notice }}
            selected={selected}
            locked={locked}
            count={count}
            totals={totals}
            failed={!place.money}
            actions={actions}
            onSelect={select}
            // CONFIRM FIRST (Pato, 2026-11-30, MESITA-5354: "before buying,
            // even if saved card, display confirmation modal saying that
            // bonus lands in 3 hours"): with a card, Pay opens the
            // confirmation and only its Pay charges; with none, Pay opens
            // Add a card, and the next Pay confirms.
            onPay={() => (co.needsCard ? void pay() : setConfirming(true))}
            // THE FINE PRINT RIDES IN THE BAR (Pato, 2026-12-06, MESITA-6219,
            // D3): the in-person line (MESITA-5071, 5302) and Admin › Offers'
            // two legal lines (MESITA-5655), under the button, so nothing sits
            // below the bar and no void opens above it.
            fine={
              <p className="text-muted-foreground flex flex-col pt-1 text-center text-ds-caption-1" data-offers-footer>
                <span data-offers-owed-by>{creditsOwedBy(locale, place.name)}</span>
                <span>{creditsHelp(locale).footer}</span>
                <span data-offers-legal>
                  {legal.noRefund} {legal.invoice}
                </span>
              </p>
            }
          />
      </div>
      {full ? <PlaceFull name={place.name} onClose={() => setFull(false)} /> : null}
      {confirming && totals ? (
        <ConfirmPay
          place={place.name}
          pay={pesos(totals.price, currency)}
          bonus={totals.bonus > 0 ? pesos(totals.bonus, currency) : null}
          wait={totals.wait}
          card={co.payCard ? `${co.payCard.label} •••• ${co.payCard.last4}` : null}
          timeZone={place.timezone || null}
          onCancel={() => setConfirming(false)}
          onPay={() => {
            setConfirming(false);
            void pay();
          }}
        />
      ) : null}
    </div>
  );
}
