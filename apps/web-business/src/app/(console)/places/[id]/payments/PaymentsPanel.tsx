"use client";

// Payments (MESITA-6275, Pato 2026-12-06: "Merge Offers and Credit into one
// page called Payments"; was Offers, MESITA-3296).
// FIXED RATES, ONE SWITCH EACH (MESITA-5134, Pato 2026-11-28): the numbers
// are Mesita's, the same at every place (Small +10% at MX$100, Medium +20% at
// MX$1,000, Big +50% at MX$10,000); a place turns EACH offer on or off.
// ONE WIDE COLUMN (MESITA-6298, Pato 2026-12-07: "maybe one wide column, not
// two columns. design this clearer"), full width, top to bottom:
//   Stripe       #stripe-account    · ./StripeRow
//   Credit       #credits-account   · ./CreditsPanel, a disclosure: open while
//                                     the setup is unfinished or a link points
//                                     into it, closed once done
//   Buy Credits  #prepaid-vouchers  · the card: Small, Medium, Big as
//                                     three tiles in a row, each its switch,
//                                     "?" (./VoucherSplit) and its sum
//   Pay Bill     #visit-checkout    · the card: the owner's switch under
//                                     Mesita's (`admin_pay_off`), the Mesita
//                                     Payments row (`pay_cards`, MESITA-6656:
//                                     guests pay the bill by card through
//                                     Mesita, the place pays only Stripe's
//                                     fee; On needs Stripe), then cash
//                                     waiting for Received
//   Bids         #bids              · ./BidsCard, only with the `bids` flag
//                                     (MESITA-6544): Take bids, where the
//                                     notifications go, accepted by hand
// Every state is one StatusBox. No waiter codes here since MESITA-6298.
// A SWITCH SAVES AT ONCE (business-payment-set, one key a call): pending
// while it saves; a refusal (a code from the server) leaves it where it was
// and shows the server's sentence; an unknown outcome (no answer, or 500
// `internal`) never turns it back by assumption: the page refetches what the
// server holds and retries at most once. Off asks first. The Stripe button
// and cash Received are actions too. Never "Mesita Pay" (Pato,
// 2026-11-10). A guest's credit is the place's debt: an offer Off stops new
// credit, never what guests hold. The owner and Mesita staff change these;
// the server refuses anyone else and repeats each rule. Configuration only
// (MESITA-3596): the money and its log live on Monitor.
// THE WORDS (MESITA-5825): explanations read from the console's catalogs
// (`offers.*`); product names (Buy Credits, Pay Bill, Stripe, the voucher
// names) and buttons stay English.

import { useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { TestBand } from "@mesita/place-profile";
import type { Icon } from "@phosphor-icons/react";
import { CoinsIcon, ReceiptIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { StatusBox, TagBox } from "@/components/place-manage/VoucherBadge";
import { ACTION, CONTROLS, QUIET, ROW, ROWS, STACK, STACK_TEXT, TEXT, VOUCHER_ON, WAITING } from "./rows";
import { openStripe, StripeRow } from "./StripeRow";
import { MesitaFeeRow } from "./MesitaFeeRow";
import { VoucherSplit } from "./VoucherSplit";
import { CreditsPanel } from "./CreditsPanel";
import { BidsCard } from "./BidsCard";
import { headline, type CreditLineView } from "@/lib/credit-lines";
import { Switch } from "@/components/ui/config";
import { ERROR_BOX_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { OFFER_KEYS, type OfferKey, PACKAGE_SEED, PAY_BILL_KEY, payBillSwitch, stripeTakesCards } from "@/lib/offers-state";
import { ticketWhen } from "@/lib/ticket-desk";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { useLanguage, useT } from "@/i18n/useT";
import {
  type CreditLimit,
  getPlacePayments,
  type LoyaltyCardsContract,
  type OffersPackage,
  type PaymentKey,
  type PaymentSettings,
  type PlacePayments,
  receiveGuestCash,
  setPlacePayment,
} from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { afterReceive, offersSaleState, offersTestBand, saveSwitch } from "@/lib/offers-switch";
import { ReturnFocus, useModalKeys } from "@/lib/use-modal-keys";

/** ONE LAYOUT FOR EVERY BOX (Pato, 2026-11-24, MESITA-4885: "more standarized
 *  … prettier and cleaner … same sections, same params"): the row classes in
 *  ./rows, shared with the Credit line row (MESITA-5432). A box is a header
 *  (mark, title, line, its one control), rows, then an optional footer. */
const FOOT = "border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6";
const SECTION = "flex flex-col overflow-hidden p-0 sm:p-0";

// THE THREE VOUCHERS (MESITA-5134; Welcome gone for the MVP, MESITA-6212), in this order. The voucher prices are the
// server's catalog in the place's currency (MX$100 · 1,000 · 10,000; US$5 ·
// 50 · 500); an older server without one falls back to BASE, the twin of
// VOUCHER_PRICE_CENTS in _shared/wallet/money.ts (Small ×1, Medium ×10,
// Big ×100). Display only: the guest's buy is priced by the server.
const BASE: Record<string, number> = { MXN: 100, USD: 5, CAD: 5 };
type VoucherRowKey = keyof PlacePayments["catalog"];
type OfferRow = { key: OfferKey; name: string; note: string; field: keyof OffersPackage; times: number; mark: Icon };
// The marks are the Vouchers list's (VoucherBadge): the ticket for a size.
const OFFER_ROWS: OfferRow[] = [
  { key: "voucher_200", name: "Small", note: "offers.noteMany", field: "small_bonus_bps", times: 1, mark: TicketIcon },
  { key: "voucher_1000", name: "Medium", note: "offers.noteMany", field: "medium_bonus_bps", times: 10, mark: TicketIcon },
  { key: "voucher_5000", name: "Big", note: "offers.noteOne", field: "big_bonus_bps", times: 100, mark: TicketIcon },
];

const pct = (bps: number) => `${bps / 100}%`;

/** Every switch on this page: the three offers, Pay Bill (MESITA-5605) and
 *  Mesita Payments (`pay_cards`, MESITA-6656). */
const CARDS_KEY = "pay_cards" as const;
type SwitchKey = OfferKey | typeof PAY_BILL_KEY | typeof CARDS_KEY;

/** The quiet grey pill (Cancel in the dialogs). */
const QUIET_PILL_CLASS = QUIET;

/** The anchors inside the Credit card: a link to one opens it. */
const CREDIT_ANCHORS = ["#credits-account", "#loyalty-cards-agreement", "#credit-lines"];
const onHashChange = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

export function PaymentsPanel({
  placeId,
  initial,
  back,
  bids = false,
  feeCardBack = false,
}: {
  placeId: string;
  initial: PlacePayments;
  back: "return" | "refresh" | null;
  /** The `bids` flag (MESITA-6544): the Bids card after Pay Bill. */
  bids?: boolean;
  /** MESITA-6648: back from the Mesita fee card page (`?fee_card=saved`). */
  feeCardBack?: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [settings, setSettings] = useState<PaymentSettings>(initial.settings);
  const [cashDue, setCashDue] = useState(initial.cash_due ?? []);
  const currency = initial.currency ?? "MXN";
  const pkg: OffersPackage = initial.package ?? PACKAGE_SEED;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [askingOff, setAskingOff] = useState<SwitchKey | null>(null);
  const [busy, setBusy] = useState<SwitchKey | "stripe" | null>(null);
  // The cash row being marked received (MESITA-4900: one request per tap).
  const [receiving, setReceiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(back === "refresh" ? t("offers.stripeExpired") : null);
  const { account, can_edit: canEdit } = initial;
  const testMode = offersTestBand(initial);
  // The limit and what guests hold move when Offers flip or a line moves; refetched then.
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  // One owner for the server snapshot (MESITA-5432): refetch() moves the
  // limit, the stock, the lines and the request catalog together.
  const [stock, setStock] = useState(initial.stock ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const pending = !canEdit || busy !== null;
  // The Turn off box keeps Tab inside it and gives focus back on close (MESITA-6029).
  const offBox = useRef<HTMLDivElement | null>(null);
  useModalKeys(offBox, askingOff !== null, () => setAskingOff(null));
  // Step 1: the Stripe Account takes cards in the server's mode (the door
  // checks that mode; the database guard accepts either).
  const takesCards = stripeTakesCards(initial);
  // Step 2, the Credit card: signed at the current terms version (the
  // server reads an older signature as unsigned, MESITA-5134 uc2a).
  // Both modules active: only then can an offer switch on.
  const modulesOn = takesCards && contract.signed;
  const anyVoucherOn = OFFER_KEYS.some((k) => settings[k]);
  // The same rule the server sells by (money-state, one source), read from
  // what is saved: "paused" is about the live place.
  const state = offersSaleState(settings, account);
  // The one Prepay flag (MESITA-5134): the server's, with the pause and the
  // Credits Limit folded in; an older server's read falls back to the rule.
  const [sale, setSale] = useState({ on: initial.vouchers_on_sale, why: initial.vouchers_paused });
  // No approved, live credit line (MESITA-5744's `no_line`, read here since
  // MESITA-5880): nothing is used up, so the banner only invites a request,
  // never "guests hold MX$0 of your credit".
  const noLine = sale.why === "no_line";
  const atLimit = sale.why === "limit" || (sale.why === undefined && !!creditLimit && creditLimit.limit_cents !== null && creditLimit.outstanding_cents >= creditLimit.limit_cents);
  const onSale = sale.on ?? (state.vouchers_on_sale && !atLimit);

  // CREDIT OPENS ITSELF (MESITA-6298) while the setup is unfinished at load
  // (no current signature or no live line), or when the URL points into it
  // (/credits redirects to #credits-account). The owner's own toggle wins
  // until the hash moves. The hash is "" on the server, so hydration matches.
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash, () => "");
  const [setupDone] = useState(() => !!initial.contract?.signed && (initial.credit_lines ?? []).some((l) => l.state === "live"));
  const [creditToggle, setCreditToggle] = useState<{ hash: string; open: boolean } | null>(null);
  const creditOpen = creditToggle && creditToggle.hash === hash ? creditToggle.open : !setupDone || CREDIT_ANCHORS.includes(hash);

  /** Everything the server holds now: after an unknown outcome, and to move
   *  the credit lines box once Offers flip or a line moves. */
  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setSettings(r.data.settings);
    setCashDue(r.data.cash_due ?? []);
    setCreditLimit(r.data.credit_limit ?? null);
    setStock(r.data.stock ?? null);
    setLines(r.data.credit_lines ?? []);
    setSale({ on: r.data.vouchers_on_sale, why: r.data.vouchers_paused });
    if (r.data.contract) setContract(r.data.contract);
    return r.data;
  }

  // The credit line's room left (MESITA-5432): the offer counts read it.
  // The lines themselves are the Credit card's.
  const live = lines.some((l) => l.state === "live");
  const room = creditLimit?.limit_cents != null && live ? headline(creditLimit.limit_cents, creditLimit.outstanding_cents) : null;
  const pendingLine = lines.some((l) => l.state === "pending");

  // Pay Bill (MESITA-5605): the owner's switch under Mesita's.
  const payBill = payBillSwitch(settings);
  // Mesita Payments (MESITA-6656): the bill by card through Mesita. Read as
  // stored (absent is Off, as the card Pay's gate reads it); On needs Stripe.
  const cardsOn = settings[CARDS_KEY] === true;

  /** One switch, an offer's or Pay Bill's: one key a call (MESITA-5134). */
  async function setOffer(key: SwitchKey, enabled: boolean) {
    setBusy(key);
    setError(null);
    try {
      // The money decision is ../../../../lib/offers-switch (saveSwitch).
      const out = await saveSwitch(key, enabled, () => attempt(setPlacePayment(placeId, key as PaymentKey, enabled)), refetch);
      if (!out.ok) return setError(out.error);
      if (out.settings) {
        setSettings(out.settings);
        void refetch();
      }
    } finally {
      setBusy(null);
    }
  }

  async function stripe() {
    setBusy("stripe");
    setError(null);
    const r = await openStripe(placeId, account, "payments");
    if (!r.ok) {
      setBusy(null);
      return setError(r.error);
    }
    window.location.assign(r.data.url);
  }

  /** A box's header: mark, title, line, and its one control on the right.
   *  `tone` paints the mark tile in an action colour; grey otherwise. */
  const head = (Mark: Icon, title: string, opts: { line?: React.ReactNode; control?: React.ReactNode; id?: string; state?: string; tone?: string } = {}) => (
    <header id={opts.id} data-place-state={opts.state} className="flex scroll-mt-24 flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 text-sm sm:flex-nowrap sm:px-6">
      {/* A phone: the title takes the whole row, the control wraps under it. */}
      <div className={cn("flex basis-full items-center gap-4 sm:basis-auto", TEXT)}>
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", opts.tone ?? "bg-muted text-foreground")}>
          <Mark size={22} weight={opts.tone ? "fill" : "bold"} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-sans text-base font-semibold">{title}</h2>
          {opts.line}
        </div>
      </div>
      {opts.control}
    </header>
  );
  const line = (text: React.ReactNode) => <p className="text-muted-foreground">{text}</p>;
  /** The one missing step, linked to the box that does it. */
  const step = (text: string, href: string) => (
    <a
      className="underline underline-offset-2"
      href={href}
      // Open Credit before the browser scrolls, so the target is on screen.
      onClick={CREDIT_ANCHORS.includes(href) ? () => flushSync(() => setCreditToggle({ hash, open: true })) : undefined}
    >
      {text}
    </a>
  );
  /** On or Off in the console's StatusBox (MESITA-6298): grey either way, the dot says it is on (MESITA-6323). */
  const stateWord = (on: boolean, saving: boolean) => (
    <span aria-live="polite" className="shrink-0">
      <StatusBox label={saving ? t("offers.saving") : on ? t("offers.on") : t("offers.off")} color="grey" dot={on && !saving} />
    </span>
  );
  const vouchersOn = OFFER_KEYS.filter((k) => settings[k]).length;
  // Why the switches can't turn on, in step order.
  const blocked = modulesOn ? null : !takesCards ? step(t("offers.needStripe"), "#stripe-account") : step(t("offers.needAgreement"), "#loyalty-cards-agreement");

  return (
    <>
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}

      {/* ONE WIDE COLUMN (MESITA-6298): Stripe, Credit, Buy Credits, Pay Bill. */}
      {/* STRIPE (MESITA-5440, Pato 2026-12-02: "one for stripe other for
          credits"; reverses MESITA-5146's one box). Its own card: getting
          paid, for offers and for card payments in Pay Bill. The row
          is ./StripeRow, shared with Onboard's first step (MESITA-5597). */}
      <div id="stripe-account" className="min-w-0 scroll-mt-24">
        <Card className={SECTION}>
          <StripeRow account={account} opening={busy === "stripe"} disabled={pending} onOpen={() => void stripe()} />
        </Card>
      </div>

      {/* MESITA FEE (MESITA-6648): Mesita's 10% on bids, charged to the
          place's card monthly; only with the bid_fee_charge flag on. */}
      {initial.bid_fee ? (
        <div id="mesita-fee" className="min-w-0 scroll-mt-24">
          <Card className={SECTION}>
            <MesitaFeeRow placeId={placeId} initial={initial.bid_fee} canEdit={canEdit} cardBack={feeCardBack} onError={setError} />
          </Card>
        </div>
      ) : null}

      {/* CREDIT (MESITA-6275; a disclosure since MESITA-6298): the Agreement
          and the credit lines, between Stripe and the offers they unlock. A
          change there refetches here, so the pause and the counts follow. */}
      <div id="credits-account" className="min-w-0 scroll-mt-24">
        <CreditsPanel
          placeId={placeId}
          initial={initial}
          open={creditOpen}
          onToggle={() => setCreditToggle({ hash, open: !creditOpen })}
          onChange={() => void refetch()}
        />
      </div>

      {/* BUY CREDITS (MESITA-5134; its look MESITA-5795): the three vouchers
          in grey (no colour since MESITA-6314), each its fixed rate and price and its own
          switch. The anchor keeps its old name: Monitor's "Turn on in Payments"
          links here (CapabilityOff). */}
      <div id="prepaid-vouchers" className="min-w-0 scroll-mt-24">
        <Card className={SECTION}>
          {head(CoinsIcon, "Buy Credits", {
            id: "offers",
            state: "offers",
            line: (
              <>
                {line(t("offers.buyCreditsAbout"))}
                {blocked ? <p className={cn(WAITING, "mt-1")}>{blocked}</p> : null}
              </>
            ),
            control: (
              <span className="shrink-0 pl-14 sm:ml-auto sm:pl-0" data-vouchers-on={vouchersOn}>
                <TagBox strong={vouchersOn > 0}>{t("offers.countOn", { on: vouchersOn, total: OFFER_KEYS.length })}</TagBox>
              </span>
            ),
          })}
          {/* PAUSED: a voucher on, vouchers not on sale. Held credit keeps working. */}
          {anyVoucherOn && !onSale ? (
            <p className={cn(WAITING, "bg-status-amber border-border border-t px-5 py-3 sm:px-6")} data-offers-paused>
              {noLine ? (
                // No line yet (MESITA-5880): only the request, no amount;
                // once one waits, it says so instead of inviting another.
                <span data-offers-no-line>
                  {t("offers.pausedNoLine")} {pendingLine ? `${t("offers.creditWaiting")}.` : <>{step(t("offers.pausedNoLineLink"), "#credit-lines")}.</>}
                </span>
              ) : atLimit && creditLimit ? (
                <>
                  {t("offers.pausedLimit", { amount: moneyLabel(creditLimit.outstanding_cents, creditLimit.currency) })}{" "}
                  {step(t("offers.pausedLimitLink"), "#credit-lines")}.
                </>
              )
                : sale.why === "paused"
                  ? t("offers.pausedMesita")
                  : (
                  <>
                    {t("offers.pausedStripe")}{" "}
                    {step(t("offers.pausedStripeLink"), "#stripe-account")}
                  </>
                )}
            </p>
          ) : null}
          {/* THE THREE VOUCHERS as one row of tiles (MESITA-6298), one under
              another on a narrow screen. A voucher switched off is quieter,
              never hidden. */}
          <ul className="border-border grid grid-cols-1 gap-4 border-t p-5 sm:p-6 lg:grid-cols-3" data-place-state="offer_rows">
            {OFFER_ROWS.flatMap((r) => {
              const isOn = settings[r.key] === true;
              const cat = initial.catalog[r.key as VoucherRowKey];
              const fallback = BASE[currency] ? BASE[currency] * 100 * r.times : null;
              const price = cat?.price_cents ?? fallback;
              if (price === null) return [];
              const bps = cat && cat.price_cents > 0 ? Math.round((cat.bonus_cents * 10000) / cat.price_cents) : pkg[r.field];
              const credit = cat?.credit_cents ?? price + Math.floor((price * bps) / 10000);
              // On is always allowed off; on needs both modules.
              const locked = pending || (!isOn && !modulesOn);
              // How many of this voucher fit in the room left on the credit
              // line, each alone (MESITA-5300, MESITA-5432).
              const left = room ? stock?.left[r.key] : undefined;
              const Mark = r.mark;
              return [
                <li key={r.key} className="border-border flex min-w-0 scroll-mt-24 flex-col gap-4 rounded-xl border p-4 text-sm" data-place-state={r.key}>
                  <div className="flex items-start gap-3">
                    {/* The pack: ink when it is on sale here, faded when off. */}
                    <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", isOn ? VOUCHER_ON : "bg-muted text-muted-foreground")}>
                      <Mark size={22} weight="fill" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className={cn("text-base font-semibold", !isOn && "text-muted-foreground")}>{r.name}</p>
                        {stateWord(isOn, busy === r.key)}
                      </div>
                      <p className="text-muted-foreground text-xs">
                        {t(r.note)}
                        {left !== undefined ? ` · ${left === 0 ? t("offers.soldOut") : t("offers.roomFor", { count: left })}` : null}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {/* How one sale divides (MESITA-5695): the server's
                          catalog line and the place's fee only. */}
                      {cat ? <VoucherSplit name={r.name} line={cat} feeBps={initial.fee_bps} currency={currency} /> : null}
                      <Switch
                        on={isOn}
                        pending={locked}
                        onClick={() => (isOn ? setAskingOff(r.key) : void setOffer(r.key, true))}
                        label={`${r.name}: ${isOn ? "on" : "off"}`}
                      />
                    </div>
                  </div>
                  {/* The pack as one sum (MESITA-6279): the bonus the loudest,
                      then what the guest pays and gets. */}
                  <dl className={cn("border-border divide-border grid grid-cols-2 divide-x overflow-hidden rounded-xl border", !isOn && "text-muted-foreground")}>
                    <div className={cn("border-border col-span-2 flex items-baseline justify-between gap-2 border-b px-3 py-2", isOn ? VOUCHER_ON : "bg-muted/50")}>
                      <dt className="text-xs">{t("offers.bonusLabel")}</dt>
                      <dd className="text-2xl leading-tight font-bold tabular-nums">+{pct(bps)}</dd>
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
                      <dt className="text-muted-foreground text-xs">{t("offers.guestPays")}</dt>
                      <dd className="font-semibold tabular-nums">{moneyLabel(price, currency)}</dd>
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
                      <dt className="text-muted-foreground text-xs">{t("offers.guestGets")}</dt>
                      <dd className="font-semibold tabular-nums">{moneyLabel(credit, currency)}</dd>
                    </div>
                  </dl>
                </li>,
              ];
            })}
          </ul>
          {/* The fine print as one line (MESITA-6298). */}
          <footer className={FOOT}>
            <p>{["offers.footBonus", "offers.footLine", "offers.footTiming", "offers.footSplit"].map((k) => t(k)).join(" · ")}</p>
          </footer>
        </Card>
      </div>

      {/* PAY BILL (MESITA-4732; its look MESITA-5795): how a guest pays the
          bill at the visit, in grey (MESITA-6314). No log here (MESITA-5173):
          logs live on Monitor. Cashback is off in the MVP (MESITA-5145). */}
      <div id="visit-checkout" className="min-w-0 scroll-mt-24">
        <Card className={SECTION}>
          {head(ReceiptIcon, "Pay Bill", {
            id: "visit-checkout-enabled",
            state: "visit_checkout",
            line: (
              <>
                {line(payBill.on ? t("offers.payBillOn") : t("offers.payBillOff"))}
                {payBill.byMesita ? (
                  <p className={cn(WAITING, "mt-1")} data-pay-bill-locked>
                    {t("offers.payBillByMesita")}
                  </p>
                ) : null}
              </>
            ),
            control: (
              <div className="flex w-full shrink-0 items-center justify-between gap-4 pl-14 sm:w-auto sm:justify-end sm:pl-0" data-pay-bill-switch>
                {stateWord(payBill.on, busy === PAY_BILL_KEY)}
                <Switch
                  on={payBill.on}
                  pending={pending || payBill.byMesita}
                  onClick={() => (payBill.on ? setAskingOff(PAY_BILL_KEY) : void setOffer(PAY_BILL_KEY, true))}
                  label={`Pay Bill: ${payBill.on ? "on" : "off"}`}
                />
              </div>
            ),
          })}
          {/* MESITA PAYMENTS (MESITA-6656): the guest pays the bill by card
              through Mesita; the place pays only Stripe's fee, Mesita none. */}
          <div className={cn(ROWS)}>
            <div className={cn(ROW, STACK)} id="mesita-payments" data-pay-cards-switch>
              <div className={STACK_TEXT}>
                <p className="font-semibold">Mesita Payments</p>
                <p className="text-muted-foreground">{t("offers.payCardsLine")}</p>
                {!cardsOn && !takesCards ? <p className={cn(WAITING, "mt-1")}>{step(t("offers.needStripe"), "#stripe-account")}</p> : null}
              </div>
              <div className={CONTROLS}>
                {stateWord(cardsOn, busy === CARDS_KEY)}
                <Switch
                  on={cardsOn}
                  pending={pending || (!cardsOn && (!takesCards || payBill.byMesita))}
                  onClick={() => (cardsOn ? setAskingOff(CARDS_KEY) : void setOffer(CARDS_KEY, true))}
                  label={`Mesita Payments: ${cardsOn ? "on" : "off"}`}
                />
              </div>
            </div>
          </div>
          {cashDue.length > 0 ? (
            <ul className="divide-border border-border divide-y border-t" data-cash-due>
              {cashDue.map((row) => (
                <li key={row.attempt_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-6">
                  <span className="min-w-0">
                    <span className="font-semibold tabular-nums">{row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : `${moneyLabel(row.credit_cents ?? 0, currency)} in credits`}</span>
                    <span className="text-muted-foreground"> · {row.guest_label} · {ticketWhen(row.created_at, initial.timezone, language)}</span>
                  </span>
                  <button
                    type="button"
                    className={ACTION}
                    disabled={!canEdit || receiving !== null}
                    onClick={() => {
                      const amount = row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : t("offers.inCredits", { amount: moneyLabel(row.credit_cents ?? 0, currency) });
                      if (!window.confirm(t("offers.markReceived", { amount }))) return;
                      setReceiving(row.attempt_id);
                      setError(null);
                      void attempt(receiveGuestCash(placeId, row.attempt_id, row.cash_cents)).then((r) => {
                        setReceiving(null);
                        const next = afterReceive(r);
                        if (next.drop) setCashDue((rows) => rows.filter((x) => x.attempt_id !== row.attempt_id));
                        // MESITA-6029: the list reads again, so the new amount is on screen.
                        if (next.refetch) void refetch();
                        if (next.error) setError(next.error === "amount_changed" ? t("offers.amountChanged") : next.error);
                      });
                    }}
                  >
                    {receiving === row.attempt_id ? t("offers.saving") : "Received"}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <footer className={FOOT} data-pay-bill-foot>
            <p>{t("offers.payBillFoot")}</p>
          </footer>
        </Card>
      </div>

      {bids ? <BidsCard placeId={placeId} initialOn={initial.settings.bids !== false} canEdit={canEdit} /> : null}

      {askingOff ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={() => setAskingOff(null)}>
          <div
            ref={offBox}
            role="dialog"
            aria-modal="true"
            aria-labelledby="hc-offers-off-title"
            className="bg-background w-full max-w-sm rounded-2xl p-6 text-sm shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ReturnFocus />
            <h2 id="hc-offers-off-title" className="text-base font-semibold">
              {t("offers.turnOffTitle", { name: askingOff === PAY_BILL_KEY ? "Pay Bill" : askingOff === CARDS_KEY ? "Mesita Payments" : OFFER_ROWS.find((r) => r.key === askingOff)?.name ?? "this offer" })}
            </h2>
            <p className="text-muted-foreground mt-2">
              {askingOff === PAY_BILL_KEY ? t("offers.turnOffPayBill") : askingOff === CARDS_KEY ? t("offers.turnOffPayCards") : t("offers.turnOffVoucher")}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET_PILL_CLASS)} autoFocus onClick={() => setAskingOff(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={PILL_BUTTON_CLASS}
                onClick={() => {
                  const key = askingOff;
                  setAskingOff(null);
                  void setOffer(key, false);
                }}
              >
                Turn off
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {/* Back from Stripe's setup and the account is not ready yet. Nothing
          polls: the line says what the owner does to see the answer (MESITA-5661). */}
      {back === "return" && account.state !== "ready" && !error ? (
        <p className="text-muted-foreground text-sm">{t("onboard.stripeChecking")}</p>
      ) : null}
      {error ? (
        // In view from every box: the row that failed may be far above (MESITA-4900).
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground text-sm">{t("offers.readOnly")}</p> : null}
    </>
  );
}
