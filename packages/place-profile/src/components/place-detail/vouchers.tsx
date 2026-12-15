"use client";

import { useEffect, useRef, useState } from "react";
import type { PlaceActions } from "../../actions";
import { usePlaceProfileLocale, usePlaceProfileT } from "../../i18n";
import { limitReopenLine } from "../../lib/limit-reopen";
import { checkoutLines, creditsHelp } from "../../lib/credits-help";
import { MONEY_VOUCHER_KEYS, type MoneyVoucherKey } from "../../money-state";
import type { PlaceDetail } from "../../place-detail";
import { BasketReceipt } from "./basket-receipt";
import { ConfirmPay, PlaceFull } from "./offer-dialogs";
import { PrepaySection } from "./prepay-section";
import { useOfferCheckout } from "./use-offer-checkout";
import { type Basket, basketItems, basketTotals, listedProducts, type ReceiptLine, type Receipt } from "./voucher-basket";
import { pesos } from "./voucher-money";

export { CreditsHowItWorks } from "./offers-how-it-works";
export { BASKET_MAX, basketItems } from "./voucher-basket";
export { payGetAmounts, pesos, readyClock } from "./voucher-money";

// THE PREPAYMENT OFFERS: FOUR ROWS AND ONE PAY BAR. Welcome, Small, Medium
// and Big are the server's voucher catalog (VOUCHER_CATALOG), one row each
// in one list, Welcome first. A row reads "Pay $X · Get $Y", its size name
// and limit small under it, and the bonus as a pill; the guest picks how many
// of each (BASKET_MAX) and the one Pay bar under the list buys the basket
// (ConfirmPay, then the receipt). What the guest pays is credit at once and
// the bonus lands after the wait the catalog line names (bonusAfterSec).
//
// Every row is always there, so the tab never reads as empty and never
// pretends: a voucher this place sells is lit, and one it does not (the
// owner's switch off, no Stripe account, not sellable by any wave yet, sales
// paused, or Welcome already had) is dimmed with one tag. The server decides
// which is which: `place.money.sell` from consumer-vouchers-list (moneyState's
// twin plus the kill switch and Welcome-once); a read with no `sell` (an older
// EF, a Google-only card) falls back to moneyState alone, with nothing for
// sale. The numbers on a row are the server's catalog when the read carries
// one; this file formats cents and never adds. The guest's credit leads the
// tab when they have any. The TestBand (components/TestBand.tsx, exported for
// the Business console) is not drawn here.
//
// decision: the marks carry colour on an achromatic screen (MESITA-2636): a
// voucher is a product with its own face, as a brand's logo is, and the same
// face the owner sees on Payments.

/** THE OFFERS PAGE IS A SHOP (Pato, 2026-11-22, MESITA-4647: "the offers can
 *  be multiselected ... don't create a special subpage ... it must feel like
 *  a shopify page. the voucher ticket is not created/saved until the sale is
 *  done"). One sticky Pay bar charges once with the saved card; a receipt
 *  replaces the list after. Nothing is stored before the card charge
 *  answers: the pick lives in this component. Each voucher's own ticket page
 *  (MESITA-4630) went. `pick` preselects one voucher (an old link) when it
 *  is buyable.
 *  ONE ROW, ONE OF IT (Pato, 2026-12-04, MESITA-5584): the screen picks a
 *  single voucher; the − n + of the multiselect went. The server's basket
 *  still takes many lines and keeps its caps (basketItems, BASKET_MAX). */


// ONE LIST, NO TABS (Pato, 2026-11-29, MESITA-5169: "remove the division
// between prepay and pay — there are no pay offers — just direct to the
// offers"): the page is the vouchers. Prepay · Pay Bill tabs (MESITA-4710 to
// MESITA-5168) are gone; Pay Bill lives on the Pay tab.

export function VouchersPane({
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
  const [picked, setPicked] = useState<MoneyVoucherKey | null | undefined>(undefined);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [full, setFull] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const paying = useRef(false);
  const [payingNow, setPayingNow] = useState(false);
  const opened = useRef(new Set<MoneyVoucherKey>());
  const asked = !loading && pick && (MONEY_VOUCHER_KEYS as readonly string[]).includes(pick) && buyable(pick as MoneyVoucherKey) ? (pick as MoneyVoucherKey) : null;
  // A PACK IS PICKED ON OPEN (Pato, 2026-12-06, MESITA-6219, D7): Big, the
  // pack the cards preview (MESITA-6667; Medium before), when it can be
  // bought, else Small; the button always
  // reads a real "Pay X · Get Y". The confirmation still stands before any
  // charge (MESITA-5354).
  const opener = (["voucher_5000", "voucher_200"] as const).find((k) => !loading && co.live && buyable(k) && co.maxQty(k) >= 1) ?? null;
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

  const select = (k: MoneyVoucherKey) => {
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
      return { key: p.key, short: p.name, qty: i.qty, pay: pesos(line.price_cents * i.qty, currency) };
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

  // THE FOUR ROWS, ALWAYS (MESITA-5439): while list-vouchers is still loading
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
            // Add a card as before, and the next Pay confirms.
            onPay={() => (co.needsCard ? void pay() : setConfirming(true))}
            // THE FINE PRINT RIDES IN THE BAR (Pato, 2026-12-06, MESITA-6219,
            // D3): the in-person line (MESITA-5071, 5302) and Admin › Offers'
            // two legal lines (MESITA-5655), under the button, so nothing sits
            // below the bar and no void opens above it.
            fine={
              <p className="text-muted-foreground flex flex-col pt-1 text-center text-xs" data-offers-footer>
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
