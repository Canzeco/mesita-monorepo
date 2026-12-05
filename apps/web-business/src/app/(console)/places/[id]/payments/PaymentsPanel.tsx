"use client";

// Offers (MESITA-3296; the Place states of Main §10 since MESITA-3589).
// FIXED RATES, ONE SWITCH EACH (MESITA-5134, Pato 2026-11-28): the numbers
// are Mesita's, the same at every place (Welcome +50% at
// MX$100, Small +10% at MX$100, Medium +15% at MX$1,000, Big +50% at
// MX$10,000); a place tunes none of them, it turns EACH offer on or off.
// One page, three cards and a shortcut (MESITA-5440 split the setup box;
// MESITA-5460 moved the credit half to its own page, Pato 2026-12-02:
// "separate offers and credit / but in offers keep a shortcut"):
//   Stripe             #stripe-account     · "Connect Stripe" until it takes
//                                            cards in the server's mode
//   Credit shortcut    #credits-account    · room left and the agreement, one
//                                            link to the Credit page
//   Offers             #prepaid-vouchers   · ONE TABLE OF FOUR ROWS (Cashback
//                                            off in the MVP, MESITA-5145): Welcome, Small,
//                                            Medium, Big (`voucher_*`): each its
//                                            fixed rate and price, "Off" or
//                                            "N%", and its own switch, disabled
//                                            until Stripe and the agreement are
//                                            done; beside it a "?" (./VoucherSplit,
//                                            MESITA-5695) opens how one sale
//                                            divides, from the server's split;
//                                            the paused banner over it
//   Visit Checkout     #visit-checkout     · THE PAY BILL SWITCH (MESITA-5605,
//                                            Pato 2026-12-04: "Pay Bill is
//                                            switchable per place"): one
//                                            switch, the stored key
//                                            `cash_payments`; Off and no bill
//                                            opens here. Mesita's switch
//                                            (`admin_pay_off`) sits above it:
//                                            while set this one reads Off and
//                                            is locked, with the reason. Then
//                                            cash waiting for Received, then
//                                            the waiter codes (./WaiterCodes,
//                                            MESITA-5796)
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

import { useState } from "react";
import Link from "next/link";
import { moneyState, TestBand } from "@mesita/place-profile";
import type { Icon } from "@phosphor-icons/react";
import { GaugeIcon, ReceiptIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { ACTION, CONTROLS, QUIET, ROW, ROWS, STACK, STACK_TEXT, TEXT, VALUE } from "./rows";
import { openStripe, STRIPE_CHECKING, StripeRow } from "./StripeRow";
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
const BLOCKED = "text-sm text-amber-800 dark:text-amber-300";
const SECTION = "flex flex-col overflow-hidden p-0 sm:p-0";

// THE FIVE ROWS (MESITA-5134), in this order. The voucher prices are the
// server's catalog in the place's currency (MX$100 · 1,000 · 10,000; US$5 ·
// 50 · 500); an older server without one falls back to BASE, the twin of
// VOUCHER_PRICE_CENTS in _shared/wallet/money.ts (Welcome and Small ×1, Medium ×10,
// Big ×100). Display only: the guest's buy is priced by the server.
const BASE: Record<string, number> = { MXN: 100, USD: 5, CAD: 5 };
type VoucherRowKey = keyof PlacePayments["catalog"];
type OfferRow = { key: OfferKey; name: string; note: string; field: keyof OffersPackage; times: number | null };
const OFFER_ROWS: OfferRow[] = [
  { key: "voucher_welcome", name: "Welcome", note: "A guest's first time here, once", field: "welcome_bonus_bps", times: 1 },
  { key: "voucher_200", name: "Small", note: "As many as they like", field: "small_bonus_bps", times: 1 },
  { key: "voucher_1000", name: "Medium", note: "As many as they like", field: "medium_bonus_bps", times: 10 },
  { key: "voucher_5000", name: "Big", note: "One per purchase", field: "big_bonus_bps", times: 100 },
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
  const [settings, setSettings] = useState<PaymentSettings>(initial.settings);
  const [cashDue, setCashDue] = useState(initial.cash_due ?? []);
  const currency = initial.currency ?? "MXN";
  const pkg: OffersPackage = initial.package ?? PACKAGE_SEED;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [askingOff, setAskingOff] = useState<SwitchKey | null>(null);
  const [busy, setBusy] = useState<SwitchKey | "stripe" | null>(null);
  // The cash row being marked received (MESITA-4900: one request per tap).
  const [receiving, setReceiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(back === "refresh" ? "The Stripe setup link expired. Open it again." : null);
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
  const atLimit = sale.why === "limit" || (sale.why === undefined && !!creditLimit && creditLimit.limit_cents !== null && creditLimit.outstanding_cents >= creditLimit.limit_cents);
  const onSale = sale.on ?? (state.vouchers_on_sale && !atLimit);

  /** Everything the server holds now: after an unknown outcome, and to move
   *  the credit lines box once Offers flip or a line moves. */
  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId));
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

  /** A box's header: mark, title, line, and its one control on the right. */
  const head = (Mark: Icon, title: string, opts: { line?: React.ReactNode; control?: React.ReactNode; id?: string; state?: string } = {}) => (
    <header id={opts.id} data-place-state={opts.state} className="flex scroll-mt-24 items-center gap-4 px-5 py-4 text-sm sm:px-6">
      <div className={cn("flex items-center gap-4", TEXT)}>
        <span className="bg-muted text-foreground grid size-9 shrink-0 place-items-center rounded-lg">
          <Mark size={20} weight="bold" aria-hidden />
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
  // Why the switches can't turn on, in step order.
  const blocked = modulesOn ? null : !takesCards ? step("Connect Stripe first", "#stripe-account") : step("Sign the Credits Agreement first", `${creditHref}#loyalty-cards-agreement`);

  return (
    <>
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail="Stripe sandbox: guests pay with test cards." /> : null}

      {/* STRIPE (MESITA-5440, Pato 2026-12-02: "one for stripe other for
          credits"; reverses MESITA-5146's one box). Its own card: getting
          paid, for offers and for card payments in Visit Checkout. The row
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
                    {room.over ? `Over by ${moneyLabel(room.cents, currency)}` : `${moneyLabel(room.cents, currency)} left`}
                  </span>
                ) : null}
                {[
                  room ? "" : null,
                  pendingLine ? "Request waiting for Mesita" : live ? null : "No credit line yet",
                  contract.signed ? "Agreement signed" : resign ? "New agreement to sign" : "Agreement not signed",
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

      {/* THE OFFERS (MESITA-5134): five rows, each its fixed rate and price
          and its own switch. The anchor keeps its old name: Monitor's "Turn
          on in Offers" links here (CapabilityOff). */}
      <div id="prepaid-vouchers" className="scroll-mt-24">
        <Card className={SECTION}>
          {head(TicketIcon, "Offers", {
            id: "offers",
            state: "offers",
            line: (
              <>
                {line("The same rates at every place on Mesita. Turn on the ones you want.")}
                {blocked ? <p className={BLOCKED}>{blocked}</p> : null}
              </>
            ),
          })}
          {/* PAUSED: a voucher on, vouchers not on sale. Held credit keeps working. */}
          {anyVoucherOn && !onSale ? (
            <p className={cn(BLOCKED, "border-border border-t px-5 py-3 text-sm sm:px-6")} data-offers-paused>
              {atLimit && creditLimit ? (
                <>
                  Voucher sales stopped: guests hold {moneyLabel(creditLimit.outstanding_cents, creditLimit.currency)} of your credit. Sales resume as they spend it, or{" "}
                  {step("request a credit line", `${creditHref}#credit-lines`)}.
                </>
              )
                : sale.why === "paused"
                  ? "Mesita paused voucher sales for a moment. Held credit still works."
                  : (
                  <>
                    Voucher sales are paused: Stripe isn&apos;t accepting charges. Held credit still works.{" "}
                    {step("Open the Stripe step", "#stripe-account")}
                  </>
                )}
            </p>
          ) : null}
          <ul className={ROWS} data-place-state="offer_rows">
            {OFFER_ROWS.flatMap((r) => {
              const isOn = settings[r.key] === true;
              const cat = r.times === null ? undefined : initial.catalog[r.key as VoucherRowKey];
              const fallback = r.times !== null && BASE[currency] ? BASE[currency] * 100 * r.times : null;
              const price = cat?.price_cents ?? fallback;
              if (r.times !== null && price === null) return [];
              const bps = cat && cat.price_cents > 0 ? Math.round((cat.bonus_cents * 10000) / cat.price_cents) : pkg[r.field];
              const credit = price === null ? null : cat?.credit_cents ?? price + Math.floor((price * bps) / 10000);
              const deal =
                price === null || credit === null
                  ? `${pct(bps)} back on every bill`
                  : `Guest pays ${moneyLabel(price, currency)}, gets ${moneyLabel(credit, currency)} (+${pct(bps)})`;
              // On is always allowed off; on needs both modules.
              const locked = pending || (!isOn && !modulesOn);
              return [
                <li key={r.key} className={cn(ROW, STACK)} data-place-state={r.key}>
                  <div className={STACK_TEXT}>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-muted-foreground">{deal}</p>
                    <p className="text-muted-foreground">
                      {r.note}
                      {/* How many of this voucher fit in the room left on the
                          credit line, each alone (MESITA-5300; Room Left row
                          folded in here, MESITA-5432). */}
                      {room && stock?.left[r.key] !== undefined ? (stock.left[r.key] === 0 ? " · Sold out" : ` · room for ${stock.left[r.key]}`) : null}
                    </p>
                  </div>
                  <div className={CONTROLS}>
                    <p className={cn(VALUE, !isOn && "text-muted-foreground")} aria-live="polite">
                      {busy === r.key ? "Saving…" : isOn ? pct(bps) : "Off"}
                    </p>
                    <div className="flex items-center gap-2">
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
            <p>You pay the bonus in food: guests spend their credit here.</p>
            <p>All offers draw on the same credit line.</p>
            <p>Guests can spend what they paid right away; the bonus lands 3 hours later.</p>
            <p>Tap ? to see Mesita&apos;s fee on one sale. Card processing is separate.</p>
          </footer>
        </Card>
      </div>

      {/* VISIT CHECKOUT (MESITA-4732): how a guest pays the bill at the visit.
          No log here (MESITA-5173): logs
          live on Monitor. Cashback is off in the MVP (MESITA-5145). */}
      <div id="visit-checkout" className="scroll-mt-24">
        <Card className={SECTION}>
          {head(ReceiptIcon, "Visit Checkout", {
            id: "visit-checkout-enabled",
            state: "visit_checkout",
            line: (
              <>
                {line(payBill.on ? "Guests pay the bill here in cash, on your terminal or with credit." : "Off: no bill can be opened here.")}
                {payBill.byMesita ? (
                  <p className={BLOCKED} data-pay-bill-locked>
                    Mesita switched Pay Bill off at this place.
                  </p>
                ) : null}
              </>
            ),
            control: (
              <div className="flex shrink-0 items-center gap-4" data-pay-bill-switch>
                <p className={cn(VALUE, !payBill.on && "text-muted-foreground")} aria-live="polite">
                  {busy === PAY_BILL_KEY ? "Saving…" : payBill.on ? "On" : "Off"}
                </p>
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
                <li key={row.attempt_id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm sm:px-6">
                  <span>
                    <span className="font-semibold">{row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : `${moneyLabel(row.credit_cents ?? 0, currency)} in credits`}</span>
                    <span className="text-muted-foreground"> · {row.guest_label} · {ticketWhen(row.created_at, "America/Monterrey")}</span>
                  </span>
                  <button
                    type="button"
                    className={ACTION}
                    disabled={!canEdit || receiving !== null}
                    onClick={() => {
                      const amount = row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : `${moneyLabel(row.credit_cents ?? 0, currency)} in credits`;
                      if (!window.confirm(`Mark ${amount} received?`)) return;
                      setReceiving(row.attempt_id);
                      setError(null);
                      void attempt(receiveGuestCash(placeId, row.attempt_id, row.cash_cents)).then((r) => {
                        setReceiving(null);
                        if (!r.ok) return setError(r.code === "amount_changed" ? "Amount changed. Refresh this list." : r.error);
                        setCashDue((rows) => rows.filter((x) => x.attempt_id !== row.attempt_id));
                      });
                    }}
                  >
                    {receiving === row.attempt_id ? "Saving…" : "Received"}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {/* The owner's waiter codes (MESITA-5796): its own component, this box only mounts it. */}
          <WaiterCodes placeId={placeId} canEdit={canEdit} payBillOn={payBill.on} />
          <footer className={FOOT} data-waiter-charge>
            <p>Credit a guest holds here pays the bill first; the tip is always paid by card or cash.</p>
          </footer>
        </Card>
      </div>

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
              Turn {askingOff === PAY_BILL_KEY ? "Pay Bill" : OFFER_ROWS.find((r) => r.key === askingOff)?.name ?? "this offer"} off?
            </h2>
            <p className="text-muted-foreground mt-2">
              {askingOff === PAY_BILL_KEY
                ? "No bill can be opened here until you turn it back on. Credit guests hold stays theirs."
                : "Guests stop buying this voucher here. Credit they already hold still works."}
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
      {back === "return" && account.state !== "ready" && !error ? (
        <p className="text-muted-foreground text-sm">{STRIPE_CHECKING}</p>
      ) : null}
      {error ? (
        // In view from every box: the row that failed may be far above (MESITA-4900).
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground text-sm">Only the owner can change offers.</p> : null}
    </>
  );
}
