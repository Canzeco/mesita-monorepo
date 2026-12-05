"use client";

// Offers (MESITA-3296; the Place states of Main §10 since MESITA-3589).
// FIXED RATES, ONE SWITCH EACH (MESITA-5134, Pato 2026-11-28): the numbers
// are Mesita's, the same at every place (Welcome +50% at
// MX$100, Small +10% at MX$100, Medium +15% at MX$1,000, Big +50% at
// MX$10,000); a place tunes none of them, it turns EACH offer on or off.
// One page, four cards (MESITA-5440 split the setup box; MESITA-5460 moved
// the credit half to its own page, Pato 2026-12-02: "separate offers and
// credit / but in offers keep a shortcut"; MESITA-5795 gave the two offers
// their action colours, Genesis N3: "more color, better design, clear split
// panel … the Pay tab has two cards, Buy Credits and Pay Bill"):
//   Stripe             #stripe-account     · "Connect Stripe" until it takes
//                                            cards in the server's mode
//   Credit shortcut    #credits-account    · room left and the agreement, one
//                                            link to the Credit page
//   Buy Credits        #prepaid-vouchers   · THE GREEN CARD, FOUR VOUCHERS
//                                            (Cashback off in the MVP, MESITA-5145):
//                                            Welcome, Small, Medium, Big
//                                            (`voucher_*`), each a pack: what
//                                            the guest pays, what the guest
//                                            gets, the bonus as the row's
//                                            loudest figure, On or Off in a
//                                            word and its own switch, disabled
//                                            until Stripe and the agreement are
//                                            done; beside it a "?" (./VoucherSplit,
//                                            MESITA-5695) opens how one sale
//                                            divides, from the server's split;
//                                            the paused banner over it. A
//                                            voucher switched off is quieter,
//                                            never hidden.
//   Pay Bill           #visit-checkout     · THE BLUE CARD, THE PAY BILL SWITCH
//                                            (MESITA-5605, Pato 2026-12-04: "Pay
//                                            Bill is switchable per place"): one
//                                            switch, the stored key
//                                            `cash_payments`; Off and no bill
//                                            opens here. Mesita's switch
//                                            (`admin_pay_off`) sits above it:
//                                            while set this one reads Off and
//                                            is locked, with the reason. Then
//                                            cash waiting for Received, then
//                                            the waiter codes (./WaiterCodes,
//                                            MESITA-5796)
//   Story Reward       #story-reward       · ./StoryRewardCard (MESITA-5960),
//                                            only while the server sends it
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

import { useState } from "react";
import Link from "next/link";
import { moneyState, TestBand } from "@mesita/place-profile";
import type { Icon } from "@phosphor-icons/react";
import { CheckCircleIcon, CircleIcon, CoinsIcon, ConfettiIcon, GaugeIcon, ReceiptIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { ACTION, BUY_CREDITS, BUY_CREDITS_TINT, PAY_BILL, QUIET, STRIPE_BAR, TEXT, VALUE, WAITING } from "./rows";
import { openStripe, StripeRow } from "./StripeRow";
import { StoryRewardCard } from "./StoryRewardCard";
import { VoucherSplit } from "./VoucherSplit";
import { WaiterCodes } from "./WaiterCodes";
import { headline, type CreditLineView } from "@/lib/credit-lines";
import { Switch } from "@/components/ui/config";
import { ERROR_BOX_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { placeTabHref } from "@/lib/routes";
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

/** ONE LAYOUT FOR EVERY BOX (Pato, 2026-11-24, MESITA-4885: "more standarized
 *  … prettier and cleaner … same sections, same params"): the row classes in
 *  ./rows, shared with the Credit line row (MESITA-5432). A box is a header
 *  (mark, title, line, its one control), rows, then an optional footer. */
const FOOT = "border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6";
const SECTION = "flex flex-col overflow-hidden p-0 sm:p-0";

// THE FOUR VOUCHERS (MESITA-5134), in this order. The voucher prices are the
// server's catalog in the place's currency (MX$100 · 1,000 · 10,000; US$5 ·
// 50 · 500); an older server without one falls back to BASE, the twin of
// VOUCHER_PRICE_CENTS in _shared/wallet/money.ts (Welcome and Small ×1, Medium ×10,
// Big ×100). Display only: the guest's buy is priced by the server.
const BASE: Record<string, number> = { MXN: 100, USD: 5, CAD: 5 };
type VoucherRowKey = keyof PlacePayments["catalog"];
type OfferRow = { key: OfferKey; name: string; note: string; field: keyof OffersPackage; times: number; mark: Icon };
// The marks are the Vouchers list's (VoucherBadge): confetti for Welcome, the ticket for a size.
const OFFER_ROWS: OfferRow[] = [
  { key: "voucher_welcome", name: "Welcome", note: "offers.noteWelcome", field: "welcome_bonus_bps", times: 1, mark: ConfettiIcon },
  { key: "voucher_200", name: "Small", note: "offers.noteMany", field: "small_bonus_bps", times: 1, mark: TicketIcon },
  { key: "voucher_1000", name: "Medium", note: "offers.noteMany", field: "medium_bonus_bps", times: 10, mark: TicketIcon },
  { key: "voucher_5000", name: "Big", note: "offers.noteOne", field: "big_bonus_bps", times: 100, mark: TicketIcon },
];

const pct = (bps: number) => `${bps / 100}%`;

/** Every switch on this page: the four offers and Pay Bill (MESITA-5605). */
type SwitchKey = OfferKey | typeof PAY_BILL_KEY;

/** The quiet grey pill (Cancel in the dialogs). */
const QUIET_PILL_CLASS = QUIET;

/** A refusal is the server's answer (it holds a code); no code, or 500
 *  `internal`, leaves the outcome unknown. */
const refused = (r: { code?: string | null }) => !!r.code && r.code !== "internal";

export function PaymentsPanel({
  placeId,
  initial,
  back,
}: {
  placeId: string;
  initial: PlacePayments;
  back: "return" | "refresh" | null;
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
  const { account, can_edit: canEdit, test_mode: testMode } = initial;
  // The limit and what guests hold move when Offers flip or a line moves; refetched then.
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  // One owner for the server snapshot (MESITA-5432): refetch() moves the
  // limit, the stock, the lines and the request catalog together.
  const [stock, setStock] = useState(initial.stock ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const pending = !canEdit || busy !== null;
  // Step 1: the Stripe Account takes cards in the server's mode (the door
  // checks that mode; the database guard accepts either).
  const takesCards = stripeTakesCards(initial);
  // Step 2, on the Credit page: signed at the current terms version (the
  // server reads an older signature as unsigned, MESITA-5134 uc2a).
  const resign = !contract.signed && (contract.outdated ?? !!contract.terms_version);
  // Both modules active: only then can an offer switch on.
  const modulesOn = takesCards && contract.signed;
  const anyVoucherOn = OFFER_KEYS.some((k) => settings[k]);
  // The same rule the server sells by (money-state, one source), read from
  // what is saved: "paused" is about the live place.
  const state = moneyState(settings, { charges_enabled: account.charges_enabled }, null);
  // The one Prepay flag (MESITA-5134): the server's, with the pause and the
  // Credits Limit folded in; an older server's read falls back to the rule.
  const [sale, setSale] = useState({ on: initial.vouchers_on_sale, why: initial.vouchers_paused });
  // No approved, live credit line (MESITA-5744's `no_line`, read here since
  // MESITA-5880): nothing is used up, so the banner only invites a request,
  // never "guests hold MX$0 of your credit".
  const noLine = sale.why === "no_line";
  const atLimit = sale.why === "limit" || (sale.why === undefined && !!creditLimit && creditLimit.limit_cents !== null && creditLimit.outstanding_cents >= creditLimit.limit_cents);
  const onSale = sale.on ?? (state.vouchers_on_sale && !atLimit);

  /** Everything the server holds now: after an unknown outcome, and to move
   *  the credit lines box once Offers flip or a line moves. */
  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setSettings(r.data.settings);
    setCreditLimit(r.data.credit_limit ?? null);
    setStock(r.data.stock ?? null);
    setLines(r.data.credit_lines ?? []);
    setSale({ on: r.data.vouchers_on_sale, why: r.data.vouchers_paused });
    if (r.data.contract) setContract(r.data.contract);
    return r.data;
  }

  // The credit line's room left (MESITA-5432): the shortcut's value and the
  // offer counts read it. The lines themselves live on the Credit page.
  const live = lines.some((l) => l.state === "live");
  const room = creditLimit?.limit_cents != null && live ? headline(creditLimit.limit_cents, creditLimit.outstanding_cents) : null;
  const creditHref = placeTabHref(placeId, "credits");
  const pendingLine = lines.some((l) => l.state === "pending");

  // Pay Bill (MESITA-5605): the owner's switch under Mesita's.
  const payBill = payBillSwitch(settings);

  /** One switch, an offer's or Pay Bill's: one key a call (MESITA-5134). */
  async function setOffer(key: SwitchKey, enabled: boolean) {
    setBusy(key);
    setError(null);
    try {
      for (let tries = 0; tries < 2; tries++) {
        const r = await attempt(setPlacePayment(placeId, key as PaymentKey, enabled));
        if (r.ok) {
          setSettings(r.data);
          void refetch();
          return;
        }
        // The server said no: the switch stays where it was.
        if (refused(r)) return setError(r.error);
        // Unknown: show what the server holds, never a guess; one retry.
        const now = await refetch();
        if (now && now.settings[key] === enabled) return;
        if (tries === 1 || !now) return setError(r.error);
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
      <div className={cn("flex items-center gap-4", TEXT)}>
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
    <a className="underline underline-offset-2" href={href}>
      {text}
    </a>
  );
  /** On or Off in a word with its glyph, so a switch is never told by colour alone. */
  const stateWord = (on: boolean, saving: boolean) => (
    <p className={cn(VALUE, "inline-flex items-center gap-1.5", !on && "text-muted-foreground")} aria-live="polite">
      {saving ? (
        t("offers.saving")
      ) : (
        <>
          {on ? <CheckCircleIcon size={18} weight="fill" aria-hidden /> : <CircleIcon size={18} weight="bold" aria-hidden />}
          {on ? t("offers.on") : t("offers.off")}
        </>
      )}
    </p>
  );
  // Why the switches can't turn on, in step order.
  const blocked = modulesOn ? null : !takesCards ? step(t("offers.needStripe"), "#stripe-account") : step(t("offers.needAgreement"), `${creditHref}#loyalty-cards-agreement`);

  return (
    <>
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}

      {/* STRIPE (MESITA-5440, Pato 2026-12-02: "one for stripe other for
          credits"; reverses MESITA-5146's one box). Its own card: getting
          paid, for offers and for card payments in Pay Bill. The row
          is ./StripeRow, shared with Onboard's first step (MESITA-5597). */}
      <div id="stripe-account" className="scroll-mt-24">
        <Card className={SECTION}>
          <StripeRow account={account} opening={busy === "stripe"} disabled={pending} onOpen={() => void stripe()} />
        </Card>
      </div>

      {/* CREDIT SHORTCUT (MESITA-5460, Pato: "in offers keep a shortcut to
          the credits page"): the room left and the agreement in one row, one
          quiet link to the Credit page, where both are done. */}
      <div id="credits-account" className="scroll-mt-24">
        <Card className={SECTION}>
          {head(GaugeIcon, "Credit", {
            state: "credit_shortcut",
            line: line(
              <>
                {room ? (
                  <span className={cn("font-semibold", room.over ? "text-destructive" : "text-foreground")}>
                    {room.over ? t("offers.creditOver", { amount: moneyLabel(room.cents, currency) }) : t("offers.creditLeft", { amount: moneyLabel(room.cents, currency) })}
                  </span>
                ) : null}
                {[
                  room ? "" : null,
                  pendingLine ? t("offers.creditWaiting") : live ? null : t("offers.creditNone"),
                  contract.signed ? t("offers.agreementSigned") : resign ? t("offers.agreementNew") : t("offers.agreementUnsigned"),
                ]
                  .filter((x) => x !== null)
                  .join(" · ")}
              </>,
            ),
            control: (
              <Link href={creditHref} className={cn(ACTION, QUIET)}>
                Open
              </Link>
            ),
          })}
        </Card>
      </div>

      {/* BUY CREDITS (MESITA-5134; its look MESITA-5795): the four vouchers
          in the Buy Credits green, each its fixed rate and price and its own
          switch. The anchor keeps its old name: Monitor's "Turn on in Offers"
          links here (CapabilityOff). */}
      <div id="prepaid-vouchers" className="scroll-mt-24">
        <Card className={SECTION}>
          <span className={cn(STRIPE_BAR, BUY_CREDITS)} aria-hidden />
          {head(CoinsIcon, "Buy Credits", {
            id: "offers",
            state: "offers",
            tone: BUY_CREDITS,
            line: (
              <>
                {line(t("offers.buyCreditsAbout"))}
                {blocked ? <p className={cn(WAITING, "mt-1")}>{blocked}</p> : null}
              </>
            ),
          })}
          {/* PAUSED: a voucher on, vouchers not on sale. Held credit keeps working. */}
          {anyVoucherOn && !onSale ? (
            <p className={cn(WAITING, "bg-status-amber border-border border-t px-5 py-3 sm:px-6")} data-offers-paused>
              {noLine ? (
                // No line yet (MESITA-5880): only the request, no amount;
                // once one waits, it says so instead of inviting another.
                <span data-offers-no-line>
                  {t("offers.pausedNoLine")} {pendingLine ? `${t("offers.creditWaiting")}.` : <>{step(t("offers.pausedNoLineLink"), `${creditHref}#credit-lines`)}.</>}
                </span>
              ) : atLimit && creditLimit ? (
                <>
                  {t("offers.pausedLimit", { amount: moneyLabel(creditLimit.outstanding_cents, creditLimit.currency) })}{" "}
                  {step(t("offers.pausedLimitLink"), `${creditHref}#credit-lines`)}.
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
          <ul className="divide-border border-border divide-y border-t" data-place-state="offer_rows">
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
              // line, each alone (MESITA-5300; Room Left row folded in here,
              // MESITA-5432).
              const left = room ? stock?.left[r.key] : undefined;
              const Mark = r.mark;
              return [
                <li key={r.key} className="flex scroll-mt-24 flex-col gap-3 px-5 py-4 text-sm sm:flex-row sm:items-center sm:gap-4 sm:px-6" data-place-state={r.key}>
                  <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center sm:gap-4">
                    {/* The pack: green when it is on sale here, grey when off. */}
                    <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", isOn ? BUY_CREDITS : "bg-muted text-muted-foreground")}>
                      <Mark size={22} weight="fill" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className={cn("text-base font-semibold", !isOn && "text-muted-foreground")}>{r.name}</p>
                          <p className="text-muted-foreground text-xs">
                            {t(r.note)}
                            {left !== undefined ? ` · ${left === 0 ? t("offers.soldOut") : t("offers.roomFor", { count: left })}` : null}
                          </p>
                        </div>
                        {/* The bonus, the row's loudest figure. */}
                        <p className={cn("shrink-0 rounded-full px-3 py-1 text-right whitespace-nowrap tabular-nums", isOn ? BUY_CREDITS_TINT : "bg-muted text-muted-foreground")}>
                          <span className="text-lg leading-none font-bold">+{pct(bps)}</span> <span className="text-xs font-medium">{t("offers.bonus")}</span>
                        </p>
                      </div>
                      <dl className={cn("mt-2 flex flex-wrap gap-x-5 gap-y-1", !isOn && "text-muted-foreground")}>
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-muted-foreground text-xs">{t("offers.guestPays")}</dt>
                          <dd className="font-semibold tabular-nums">{moneyLabel(price, currency)}</dd>
                        </div>
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-muted-foreground text-xs">{t("offers.guestGets")}</dt>
                          <dd className="font-semibold tabular-nums">{moneyLabel(credit, currency)}</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-3 pl-13 sm:justify-end sm:pl-0">
                    {stateWord(isOn, busy === r.key)}
                    <div className="flex items-center gap-1">
                      {/* How one sale divides (MESITA-5695), on or off: the
                          server's catalog line and the place's fee only. */}
                      {cat ? <VoucherSplit name={r.name} line={cat} feeBps={initial.fee_bps} currency={currency} /> : null}
                      <Switch
                        on={isOn}
                        pending={locked}
                        onClick={() => (isOn ? setAskingOff(r.key) : void setOffer(r.key, true))}
                        label={`${r.name}: ${isOn ? "on" : "off"}`}
                      />
                    </div>
                  </div>
                </li>,
              ];
            })}
          </ul>
          <footer className={FOOT}>
            <p>{t("offers.footBonus")}</p>
            <p>{t("offers.footLine")}</p>
            <p>{t("offers.footTiming")}</p>
            <p>{t("offers.footSplit")}</p>
          </footer>
        </Card>
      </div>

      {/* PAY BILL (MESITA-4732; its look MESITA-5795): how a guest pays the
          bill at the visit, in the Pay Bill blue. No log here (MESITA-5173):
          logs live on Monitor. Cashback is off in the MVP (MESITA-5145). */}
      <div id="visit-checkout" className="scroll-mt-24">
        <Card className={SECTION}>
          <span className={cn(STRIPE_BAR, PAY_BILL)} aria-hidden />
          {head(ReceiptIcon, "Pay Bill", {
            id: "visit-checkout-enabled",
            state: "visit_checkout",
            tone: PAY_BILL,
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
          {cashDue.length > 0 ? (
            <ul className="divide-border border-border divide-y border-t" data-cash-due>
              {cashDue.map((row) => (
                <li key={row.attempt_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-6">
                  <span className="min-w-0">
                    <span className="font-semibold tabular-nums">{row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : `${moneyLabel(row.credit_cents ?? 0, currency)} in credits`}</span>
                    <span className="text-muted-foreground"> · {row.guest_label} · {ticketWhen(row.created_at, "America/Monterrey", language)}</span>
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
                        if (!r.ok) return setError(r.code === "amount_changed" ? t("offers.amountChanged") : r.error);
                        setCashDue((rows) => rows.filter((x) => x.attempt_id !== row.attempt_id));
                      });
                    }}
                  >
                    {receiving === row.attempt_id ? t("offers.saving") : "Received"}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {/* The owner's waiter codes (MESITA-5796): its own component, this box only mounts it. */}
          <WaiterCodes placeId={placeId} canEdit={canEdit} payBillOn={payBill.on} />
          <footer className={FOOT} data-waiter-charge>
            <p>{t("offers.payBillFoot")}</p>
          </footer>
        </Card>
      </div>

      {/* STORY REWARD (MESITA-5960): only while the server offers it. */}
      {initial.post_reward ? <StoryRewardCard placeId={placeId} initial={initial.post_reward} canEdit={canEdit} onError={setError} /> : null}

      {askingOff ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={() => setAskingOff(null)} onKeyDown={(e) => e.key === "Escape" && setAskingOff(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hc-offers-off-title"
            className="bg-background w-full max-w-sm rounded-2xl p-6 text-sm shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="hc-offers-off-title" className="text-base font-semibold">
              {t("offers.turnOffTitle", { name: askingOff === PAY_BILL_KEY ? "Pay Bill" : OFFER_ROWS.find((r) => r.key === askingOff)?.name ?? "this offer" })}
            </h2>
            <p className="text-muted-foreground mt-2">
              {askingOff === PAY_BILL_KEY ? t("offers.turnOffPayBill") : t("offers.turnOffVoucher")}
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
