"use client";

// Offers (MESITA-3296; the Place states of Main §10 since MESITA-3589).
// FIXED RATES, ONE SWITCH EACH (MESITA-5134, Pato 2026-11-28): the numbers
// are Mesita's, the same at every place (Welcome +50% at
// MX$100, Small +10% at MX$100, Medium +15% at MX$1,000, Big +50% at
// MX$10,000); a place tunes none of them, it turns EACH offer on or off.
// One page: Offers Setup (one box, its rows in order), then the offers:
//   Offers Setup       #credits-account    · ONE BOX (Pato, 2026-11-28,
//                                            MESITA-5146), four rows:
//     Stripe Account   #stripe-account     · "Connect Stripe" until it takes
//                                            cards in the server's mode
//     Credits Agreement #loyalty-cards-agreement · signed at an older terms
//                                            version reads unsigned, "sign the
//                                            new version"
//     Credits Limit    #credit-limit
//     Credits Outstanding #credits-outstanding
//   Offers             #prepaid-vouchers   · ONE TABLE OF FOUR ROWS (Cashback
//                                            off in the MVP, MESITA-5145): Welcome, Small,
//                                            Medium, Big (`voucher_*`): each its
//                                            fixed rate and price, "Off" or
//                                            "N%", and its own switch, disabled
//                                            until steps 1 and 2 are done; the
//                                            paused banner over it
//   Visit Checkout     #visit-checkout     · cash waiting for Received; the
//                                            waiter codes, one per waiter
//                                            (name + Mesita's random 6 digits),
//                                            always asked
// A SWITCH SAVES AT ONCE (business-web-set-payment, one key a call): pending
// while it saves; a refusal (a code from the server) leaves it where it was
// and shows the server's sentence; an unknown outcome (no answer, or 500
// `internal`) never turns it back by assumption: the page refetches what the
// server holds and retries at most once. Off asks first. Agree, the Stripe
// button and cash Received are actions too. Never "Mesita Pay" (Pato,
// 2026-11-10). A guest's credit is the place's debt: an offer Off stops new
// credit, never what guests hold. The owner and Mesita staff change these;
// the server refuses anyone else and repeats each rule. Configuration only
// (MESITA-3596): the money and its log live on Monitor.

import { useState } from "react";
import { moneyState, TestBand } from "@mesita/place-profile";
import type { Icon } from "@phosphor-icons/react";
import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  ReceiptIcon,
  StripeLogoIcon,
  TicketIcon,
  WalletIcon,
} from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { WaiterCodes } from "./WaiterCodes";
import { Switch } from "@/components/ui/config";
import { ERROR_BOX_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { placeTabHref, returnUrl } from "@/lib/routes";
import { OFFER_KEYS, type OfferKey, PACKAGE_SEED, stripeTakesCards } from "@/lib/offers-state";
import { day } from "@/lib/format";
import { ticketWhen } from "@/lib/ticket-desk";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import {
  openPaymentDashboard,
  type CreditLimit,
  getPlacePayments,
  type LoyaltyCardsContract,
  type OffersPackage,
  type PaymentAccount,
  type PaymentKey,
  type PaymentSettings,
  type PlacePayments,
  type StripeStage,
  receiveGuestCash,
  setPlacePayment,
  signLoyaltyCardsContract,
  startPaymentOnboarding,
} from "@/lib/business-api";
import { attempt } from "@/lib/attempt";

/** ONE LAYOUT FOR EVERY BOX (Pato, 2026-11-24, MESITA-4885: "more standarized
 *  … prettier and cleaner … same sections, same params"). A box is a header
 *  (mark, title, line, its one control), rows, then an optional footer. A row
 *  is text left and its value or controls right, all ending on one edge; on a
 *  phone, controls (not plain values) drop under the text. */
const ROW = "flex scroll-mt-24 items-center gap-4 px-5 py-3 text-sm sm:px-6 sm:min-h-17";
const STACK = "flex-wrap gap-y-2.5 sm:flex-nowrap";
const TEXT = "min-w-0 flex-1";
const STACK_TEXT = "min-w-0 basis-full sm:basis-0 sm:flex-1";
const CONTROLS = "flex w-full shrink-0 items-center justify-between gap-4 sm:w-auto sm:justify-end";
const VALUE = "shrink-0 text-right font-semibold whitespace-nowrap tabular-nums";
const ROWS = "divide-border border-border divide-y border-t";
const ACTION = cn(PILL_BUTTON_CLASS, "h-10 shrink-0 px-4 text-sm whitespace-nowrap");
const FOOT = "border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6";
const BLOCKED = "text-xs text-amber-800 dark:text-amber-300";
const SECTION = "flex flex-col overflow-hidden p-0 sm:p-0";

// THE FIVE ROWS (MESITA-5134), in this order. The voucher prices are the
// server's catalog in the place's currency (MX$100 · 1,000 · 10,000; US$5 ·
// 50 · 500); an older server without one falls back to BASE, the twin of
// VOUCHER_PRICE_CENTS in _shared/money.ts (Welcome and Small ×1, Medium ×10,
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

/** An amount in whole units where it is whole: MX$10,000, MX$20, $12.50. */
function wholeMoney(cents: number, currency: string): string {
  const whole = Math.round(cents) % 100 === 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(cents / 100);
  } catch {
    return moneyLabel(cents, currency);
  }
}

const pct = (bps: number) => `${bps / 100}%`;

/** The currency's name in the plural (MESITA-3913). */
const CURRENCY_NAME: Record<string, string> = {
  MXN: "Mexican pesos", USD: "US dollars", CAD: "Canadian dollars", EUR: "euros", GBP: "pounds sterling",
  BRL: "Brazilian reais", COP: "Colombian pesos", CLP: "Chilean pesos", PEN: "Peruvian soles", JPY: "Japanese yen",
};

/** The Stripe Account's seven values, in the owner's words. */
const STAGE_LABEL: Record<StripeStage, string> = {
  none: "Not connected",
  onboarding: "Onboarding",
  in_review: "In review",
  connected: "Connected",
  action_needed: "Action needed",
  payouts_paused: "Payouts paused",
  restricted: "Restricted",
};

const COUNTRY: Record<string, string> = {
  MX: "Mexico", US: "United States", CA: "Canada", GB: "United Kingdom", BR: "Brazil", JP: "Japan",
  ES: "Spain", FR: "France", DE: "Germany", IT: "Italy", NL: "Netherlands", PT: "Portugal", IE: "Ireland", BE: "Belgium", AT: "Austria",
};

/** The quiet grey pill (Cancel in the dialogs). */
const QUIET_PILL_CLASS = "bg-muted text-foreground hover:bg-muted/70 hover:opacity-100";

function accountCopy(a: PaymentAccount): { line: string; button: string | null; open: boolean } {
  switch (a.state) {
    case "none":
      return { line: "Your own account, where voucher sales land. Offers need it.", button: "Connect Stripe", open: false };
    case "onboarding":
      return { line: "Setup not finished.", button: "Continue setup", open: false };
    case "restricted":
      return {
        line: a.requirements_due > 0 ? `Stripe needs ${a.requirements_due} more ${a.requirements_due === 1 ? "thing" : "things"} from you.` : "Stripe is reviewing your account.",
        button: "Finish setup",
        open: false,
      };
    case "ready":
      return { line: a.payouts_enabled ? "Ready: payments and payouts." : "Ready for payments. Payouts are still being set up.", button: "Open Stripe", open: true };
  }
}

function signedOn(c: LoyaltyCardsContract): string {
  if (!c.signed_at) return "Signed";
  // One fixed zone: the server and the browser print the same day.
  return `Signed ${day(c.signed_at)}`;
}

/** What the Credit Limit box says about where the limit comes from. */
function limitLine(c: CreditLimit): string {
  switch (c.tier) {
    case "none":
      return "No new credit until Offers are on.";
    case "credits":
      return "Credits agreement signed.";
    case "stripe":
      return "Credits agreement signed and the Stripe Account takes cards.";
    case "custom":
      return "Set by Mesita for this place.";
    case "default":
      return `The standard limit in ${CURRENCY_NAME[c.currency] ?? c.currency}.`;
  }
}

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
  const [agreeing, setAgreeing] = useState(false);
  const [askingOff, setAskingOff] = useState<OfferKey | null>(null);
  const [busy, setBusy] = useState<OfferKey | "stripe" | "contract" | "guest_check" | null>(null);
  // The cash row being marked received (MESITA-4900: one request per tap).
  const [receiving, setReceiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(back === "refresh" ? "The Stripe setup link expired. Open it again." : null);
  const { account, can_edit: canEdit, test_mode: testMode, fee } = initial;
  // The tier and what guests hold move when Offers flip; refetched then.
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const copy = accountCopy(account);
  const ready = account.state === "ready";
  const stage: StripeStage = account.stage ?? (ready ? "connected" : account.state === "none" ? "none" : "onboarding");
  const pending = !canEdit || busy !== null;
  // Step 1: the Stripe Account takes cards in the server's mode (the door
  // checks that mode; the database guard accepts either).
  const takesCards = stripeTakesCards(initial);
  // Step 2: signed at the current terms version (the server reads an older
  // signature as unsigned and keeps its version, MESITA-5134 uc2a).
  const resign = !contract.signed && (contract.outdated ?? !!contract.terms_version);
  // Both modules active: only then can an offer switch on.
  const modulesOn = takesCards && contract.signed;
  const anyVoucherOn = OFFER_KEYS.some((k) => settings[k]);
  // The same rule the server sells by (money-state, one source), read from
  // what is saved: "paused" is about the live place.
  const state = moneyState({ ...settings, has_place_code: true }, { charges_enabled: account.charges_enabled, fee_hold: fee.hold }, null);
  // The one Prepay flag (MESITA-5134): the server's, with the pause and the
  // Credits Limit folded in; an older server's read falls back to the rule.
  const [sale, setSale] = useState({ on: initial.vouchers_on_sale, why: initial.vouchers_paused });
  const atLimit = sale.why === "limit" || (sale.why === undefined && !!creditLimit && creditLimit.limit_cents !== null && creditLimit.outstanding_cents >= creditLimit.limit_cents);
  const onSale = sale.on ?? (state.vouchers_on_sale && !atLimit);

  /** Everything the server holds now: after an unknown outcome, and to move
   *  the Credits Limit box once Offers flip. */
  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId));
    if (!r.ok) return null;
    setSettings(r.data.settings);
    setCreditLimit(r.data.credit_limit ?? null);
    setSale({ on: r.data.vouchers_on_sale, why: r.data.vouchers_paused });
    if (r.data.contract) setContract(r.data.contract);
    return r.data;
  }

  /** One offer's switch: one key a call (MESITA-5134). */
  async function setOffer(key: OfferKey, enabled: boolean) {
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

  /** "Is this your guest?" (MESITA-5271): a waiter step, nothing about money. */
  async function setGuestCheck(enabled: boolean) {
    setBusy("guest_check");
    setError(null);
    const r = await attempt(setPlacePayment(placeId, "guest_check", enabled));
    setBusy(null);
    if (r.ok) return setSettings(r.data);
    setError(r.error);
    if (!refused(r)) void refetch();
  }

  async function agree() {
    setBusy("contract");
    setError(null);
    const r = await attempt(signLoyaltyCardsContract(placeId));
    setBusy(null);
    setAgreeing(false);
    if (!r.ok) return setError(r.error);
    setContract(r.data);
    void refetch();
  }

  async function stripe() {
    setBusy("stripe");
    setError(null);
    const r = await attempt(copy.open ? openPaymentDashboard(placeId) : startPaymentOnboarding(placeId, returnUrl(placeTabHref(placeId, "payments"))));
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
  const tick = (done: boolean, label: string) =>
    done ? (
      <span className="text-foreground inline-flex items-center gap-1 text-xs font-semibold" data-step-done>
        <CheckCircleIcon size={16} weight="fill" aria-hidden /> {label}
      </span>
    ) : null;

  /** The one missing step, linked to the box that does it. */
  const step = (text: string, href: string) => (
    <a className="underline underline-offset-2" href={href}>
      {text}
    </a>
  );
  // Why the switches can't turn on, in step order.
  const blocked = modulesOn ? null : !takesCards ? step("Connect Stripe first", "#stripe-account") : step("Sign the credits agreement first", "#loyalty-cards-agreement");

  return (
    <>
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail="Stripe sandbox: guests pay with Stripe's test cards, no real money moves." /> : null}
      {fee.hold ? (
        <p className={cn(ERROR_BOX_CLASS, "flex flex-wrap items-center justify-between gap-3")} data-fee-hold>
          <span>
            Mesita&apos;s invoice
            {fee.invoice ? ` of ${moneyLabel(fee.invoice.amount_cents, fee.invoice.currency)}` : ""} is unpaid, so card payments and vouchers are off.
            They come back on by themselves once it is paid.
          </span>
          {fee.invoice?.url ? (
            <a className={cn(PILL_BUTTON_CLASS, "shrink-0")} href={fee.invoice.url} target="_blank" rel="noreferrer">
              Pay invoice
            </a>
          ) : null}
        </p>
      ) : null}

      {/* OFFERS SETUP: ONE BOX, the two steps as rows in order (Pato,
          2026-11-28, MESITA-5146: "merge these two into same box"). The rows
          keep their anchors: #stripe-account is the Stripe row, and
          #credits-account is the whole box. */}
      <div id="credits-account" className="scroll-mt-24">
        <Card className={SECTION}>
          {head(WalletIcon, "Offers Setup", { line: tick(modulesOn, "Ready") })}
          <ul className={ROWS}>
            <li id="stripe-account" className={cn(ROW, STACK)} data-place-state="stripe">
              <div className={cn("flex items-center gap-4", STACK_TEXT)}>
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#635BFF] text-white">
                  <StripeLogoIcon size={20} weight="bold" aria-hidden />
                </span>
                {/* TWO LINES, the other rows' height (Pato, 2026-11-29,
                    MESITA-5173: "it must be same height as other boxes"). The
                    state on the right already says it takes cards. */}
                <div className="min-w-0">
                  <p className="font-medium">Stripe Account</p>
                  <p className="text-muted-foreground sm:truncate">
                    {ready
                      ? [account.country ? COUNTRY[account.country] ?? account.country : null, testMode ? "Sandbox" : "Live", copy.line].filter(Boolean).join(" · ")
                      : `${copy.line}${testMode ? " Sandbox." : ""}`}
                  </p>
                </div>
              </div>
              <div className={CONTROLS}>
                <p className={cn(VALUE, !ready && "text-muted-foreground")}>{STAGE_LABEL[stage]}</p>
                {copy.button ? (
                  // Stripe's purple in every state (Pato, 2026-11-24, MESITA-4885).
                  <button
                    type="button"
                    className={cn(ACTION, "bg-[#635BFF] text-white hover:bg-[#5249e6] hover:opacity-100")}
                    disabled={pending}
                    onClick={() => void stripe()}
                  >
                    {busy === "stripe" ? "Opening…" : copy.button}
                    {ready && busy !== "stripe" ? <ArrowSquareOutIcon size={16} weight="bold" aria-hidden /> : null}
                  </button>
                ) : null}
              </div>
            </li>
            <li id="loyalty-cards-agreement" className={cn(ROW, !contract.signed && STACK)} data-place-state="loyalty_cards_contract">
              <div className={contract.signed ? TEXT : STACK_TEXT}>
                <p className="font-medium">Credits Agreement</p>
                <p className="text-muted-foreground">
                  {resign ? "The credits agreement changed: sign the new version." : "Your agreement with Mesita to run credits here."}
                </p>
              </div>
              <div className={contract.signed ? undefined : CONTROLS}>
                <p className={cn(VALUE, !contract.signed && "text-muted-foreground")}>{contract.signed ? signedOn(contract) : resign ? "New version" : "Not signed"}</p>
                {contract.signed ? null : (
                  <button type="button" className={ACTION} disabled={pending} onClick={() => setAgreeing(true)}>
                    {resign ? "Sign the new version" : "Sign the credits agreement"}
                  </button>
                )}
              </div>
            </li>
            {/* CREDITS LIMIT · CREDITS OUTSTANDING (MESITA-4752). Older servers send no limit: no rows. */}
            {creditLimit ? (
              <li id="credit-limit" className={ROW} data-place-state="credit_limit">
                <div className={TEXT}>
                  <p className="font-medium">Credits Limit</p>
                  <p className="text-muted-foreground">{limitLine(creditLimit)}</p>
                  {creditLimit.next ? (
                    <p className={BLOCKED}>
                      {creditLimit.next.step === "credits"
                        ? step(`Sign the credits agreement → ${wholeMoney(creditLimit.next.limit_cents, creditLimit.currency)}`, "#loyalty-cards-agreement")
                        : step(`Connect Stripe Account → ${wholeMoney(creditLimit.next.limit_cents, creditLimit.currency)}`, "#stripe-account")}
                    </p>
                  ) : null}
                </div>
                <p className={cn(VALUE, creditLimit.limit_cents === null && "text-muted-foreground")}>
                  {creditLimit.limit_cents === null ? "No new credit" : wholeMoney(creditLimit.limit_cents, creditLimit.currency)}
                </p>
              </li>
            ) : null}
            {creditLimit ? (
              <li id="credits-outstanding" className={ROW} data-place-state="credits_outstanding">
                <div className={TEXT}>
                  <p className="font-medium">Credits Outstanding</p>
                  <p className="text-muted-foreground">What guests hold here now: your debt, always honoured.</p>
                </div>
                <p className={VALUE}>{wholeMoney(creditLimit.outstanding_cents, creditLimit.currency)}</p>
              </li>
            ) : null}
            {/* ROOM LEFT (Pato, 2026-11-30, MESITA-5300: "the stock is not
                unlimited"): what is still free under the limit and how many of
                each voucher fit in it, each alone. Guests see only Plenty left ·
                Few left · Sold out. */}
            {creditLimit && initial.stock ? (
              <li id="credits-room" className={ROW} data-place-state="credits_room">
                <div className={TEXT}>
                  <p className="font-medium">Room Left</p>
                  <p className="text-muted-foreground">
                    {OFFER_ROWS.filter((r) => initial.stock?.left[r.key] !== undefined)
                      .map((r) => `${initial.stock!.left[r.key]} ${r.name}`)
                      .join(" · ")}
                    {" "}fit now. All offers share it.
                  </p>
                </div>
                <p className={VALUE}>{wholeMoney(initial.stock.room_cents, creditLimit.currency)}</p>
              </li>
            ) : null}
          </ul>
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
              {atLimit && creditLimit
                ? `Voucher sales stopped: guests hold ${wholeMoney(creditLimit.outstanding_cents, creditLimit.currency)} of your credit. Sales resume as they spend it, or ask Mesita to raise your limit.`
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
                  : `Guest pays ${wholeMoney(price, currency)}, gets ${wholeMoney(credit, currency)} (+${pct(bps)})`;
              // On is always allowed off; on needs both modules.
              const locked = pending || (!isOn && !modulesOn);
              return [
                <li key={r.key} className={cn(ROW, STACK)} data-place-state={r.key}>
                  <div className={STACK_TEXT}>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-muted-foreground">{deal}</p>
                    <p className="text-muted-foreground text-xs">{r.note}</p>
                  </div>
                  <div className={CONTROLS}>
                    <p className={cn(VALUE, !isOn && "text-muted-foreground")} aria-live="polite">
                      {busy === r.key ? "Saving…" : isOn ? pct(bps) : "Off"}
                    </p>
                    <Switch
                      on={isOn}
                      pending={locked}
                      onClick={() => (isOn ? setAskingOff(r.key) : void setOffer(r.key, true))}
                      label={`${r.name}: ${isOn ? "on" : "off"}`}
                    />
                  </div>
                </li>,
              ];
            })}
          </ul>
          <footer className={FOOT}>
            <p>You pay the bonus in food: guests spend their credit here.</p>
            <p>Guests can spend what they paid right away; the bonus lands 3 hours later.</p>
            <p>Stripe pays you when a voucher sells, minus its card fee and Mesita&apos;s.</p>
          </footer>
        </Card>
      </div>

      {/* VISIT CHECKOUT (MESITA-4732): how a guest pays the bill at the visit,
          and the waiter code that sends it. No log here (MESITA-5173): logs
          live on Monitor. Cashback is off in the MVP (MESITA-5145). */}
      <div id="visit-checkout" className="scroll-mt-24">
        <Card className={SECTION}>
          {head(ReceiptIcon, "Visit Checkout", {
            id: "visit-checkout-enabled",
            state: "visit_checkout",
            line: line("Guests pay the bill here in cash, on your terminal or with credit."),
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
          {/* WAITER CODES, one per waiter (MESITA-5218), inside this box (Pato,
              2026-11-29, MESITA-5173). Configuration only: the code's name is on
              the visit (MESITA-4890: "just to configure, not to monitor"). */}
          {/* CHECK THE GUEST (Pato, MESITA-5271): "Is this your guest?" is a step
              of its own only where the owner turns it on; Off, the waiter goes
              from the code to the bill. */}
          <div className={cn(ROW, "border-border border-t")} data-place-state="guest_check">
            <div className={TEXT}>
              <p className="font-medium">Check the guest</p>
              <p className="text-muted-foreground">Before the bill, the waiter sees the guest&apos;s photo and name and confirms it&apos;s them.</p>
            </div>
            <p className={cn(VALUE, !settings.guest_check && "text-muted-foreground")} aria-live="polite">
              {busy === "guest_check" ? "Saving…" : settings.guest_check ? "On" : "Off"}
            </p>
            <Switch
              on={settings.guest_check === true}
              pending={pending}
              onClick={() => void setGuestCheck(!settings.guest_check)}
              label={`Check the guest: ${settings.guest_check ? "on" : "off"}`}
            />
          </div>
          <WaiterCodes placeId={placeId} initialCodes={initial.staff_codes} canEdit={canEdit} onError={setError} />
          <footer className={FOOT} data-waiter-charge>
            <p>Credit a guest holds here pays the bill first; the tip is always paid by card or cash.</p>
          </footer>
        </Card>
      </div>

      {agreeing ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={() => !pending && setAgreeing(false)} onKeyDown={(e) => e.key === "Escape" && !pending && setAgreeing(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hc-agreement-title"
            className="bg-background w-full max-w-sm rounded-2xl p-6 text-sm shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="hc-agreement-title" className="text-base font-semibold">
              Credits Agreement
            </h2>
            <p className="text-muted-foreground mt-2">{contract.text ?? "The full agreement will be added before launch."}</p>
            {/* MESITA-3923: the currency is agreed here, and fixed by the signature. */}
            <p className="mt-2 font-medium" data-agreement-currency>
              Your credits run in {currency} ({CURRENCY_NAME[currency] ?? currency}). Signing fixes it.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET_PILL_CLASS)} autoFocus disabled={busy === "contract"} onClick={() => setAgreeing(false)}>
                Cancel
              </button>
              <button type="button" className={PILL_BUTTON_CLASS} disabled={busy === "contract"} onClick={() => void agree()}>
                {busy === "contract" ? "Signing…" : "Agree"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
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
              Turn {OFFER_ROWS.find((r) => r.key === askingOff)?.name ?? "this offer"} off?
            </h2>
            <p className="text-muted-foreground mt-2">
              Guests stop buying this voucher here. Credit they already hold still works.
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
        <p className="text-muted-foreground text-sm">Stripe is still checking your details. This page updates when it answers.</p>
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
