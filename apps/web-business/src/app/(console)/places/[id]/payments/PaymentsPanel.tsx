"use client";

// Payments, the onboarded view (MESITA-6713, Pato 2026-12-11 on the design
// canvas, board V5: "one table for switches", the rest in one Accounts box).
// One column, top to bottom:
//   Switches   ./SwitchesTable: Bill (`pay_cards`), Voucher - Small
//              (`voucher_200`), Voucher - Big (`voucher_5000`), Bid (`bids`,
//              only with the bids flag). Why a switch is locked or vouchers
//              are not selling sits above the table.
// No Analytics here (MESITA-6731, Pato: "avoid redundancies, no
// Analytics on the Payments page"): the numbers live under Activity.
//   Accounts   ./AccountsCard: Stripe account, Credit Account, Credit line,
//              then the bid fee card with its flag
//   Activity   ./ActivityBanner: See activity, See payouts (MESITA-6807)
// No "cash payments to mark Received" (Pato: "that doesn't happen"): a cash
// payment still waiting shows under the table only if one exists.
// FIXED RATES, ONE SWITCH EACH (MESITA-5134): the numbers are Mesita's, the
// same at every place; a place turns each payment on or off.
// A SWITCH SAVES AT ONCE (business-payment-set, one key a call): pending
// while it saves; a refusal (a code from the server) leaves it where it was
// and shows the server's sentence; an unknown outcome never turns it back by
// assumption: the page refetches what the server holds and retries at most
// once (lib/offers-switch saveSwitch). Off asks first, except Bid (it stops
// new bids only). A guest's credit is the place's debt: a voucher Off stops
// new credit, never what guests hold. The owner and Mesita staff change
// these; the server refuses anyone else and repeats each rule.
// THE WORDS (MESITA-5825): explanations read from the `offers` catalog;
// product names (Bill, the vouchers, Bid, Stripe) and buttons stay English.

import { useRef, useState } from "react";
import { TestBand } from "@mesita/place-profile";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { ACTION, QUIET, WAITING } from "./rows";
import { useRouter } from "next/navigation";
import { openStripe, type StripeAct, stripeAsks, StripeRow } from "./StripeRow";
import { AccountsCard } from "./AccountsCard";
import { ActivityBanner } from "./ActivityBanner";
import { PAYMENT_NAMES, type SwitchRow, SwitchesTable } from "./SwitchesTable";
import { ERROR_BOX_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { OFFER_KEYS, type OfferKey, PACKAGE_SEED, payBillSwitch, stripeTakesCards } from "@/lib/offers-state";
import { ticketWhen } from "@/lib/ticket-desk";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { useLanguage, useT } from "@/i18n/useT";
import { type CreditLimit, getPlacePayments, type LoyaltyCardsContract, type OffersPackage, type PaymentKey, type PaymentSettings, type PlacePayments, receiveGuestCash, setPlacePayment } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { afterReceive, offersSaleState, offersTestBand, saveSwitch } from "@/lib/offers-switch";
import { ReturnFocus, useModalKeys } from "@/lib/use-modal-keys";

// THE TWO VOUCHERS (MESITA-5134; Medium off sale, MESITA-6667), in this
// order. The prices are the server's catalog in the place's currency; an
// older server without one falls back to BASE, the twin of
// VOUCHER_PRICE_CENTS in _shared/wallet/money.ts (Small ×1, Big ×10).
// Display only: the guest's buy is priced by the server.
const BASE: Record<string, number> = { MXN: 200, USD: 10, CAD: 10 };
type VoucherRowKey = keyof PlacePayments["catalog"];
type OfferRow = { key: OfferKey; name: string; field: keyof OffersPackage; times: number };
const OFFER_ROWS: OfferRow[] = [
  { key: "voucher_200", name: PAYMENT_NAMES.small, field: "small_bonus_bps", times: 1 },
  { key: "voucher_5000", name: PAYMENT_NAMES.big, field: "big_bonus_bps", times: 10 },
];

const pct = (bps: number) => `${bps / 100}%`;

/** Every switch on this page: the two vouchers, Bill (`pay_cards`,
 *  MESITA-6656: the bill by card through Mesita) and Bid (`bids`). */
const CARDS_KEY = "pay_cards" as const;
const BIDS_KEY = "bids" as const;
type SwitchKey = OfferKey | typeof CARDS_KEY | typeof BIDS_KEY;

/** The voucher rows, priced from the server's catalog. Shared with the steps view. */
function voucherSwitchRows(initial: PlacePayments, t: ReturnType<typeof useT>) {
  const currency = initial.currency ?? "MXN";
  const pkg: OffersPackage = initial.package ?? PACKAGE_SEED;
  return OFFER_ROWS.flatMap((r) => {
    const cat = initial.catalog[r.key as VoucherRowKey];
    const fallback = BASE[currency] ? BASE[currency] * 100 * r.times : null;
    const price = cat?.price_cents ?? fallback;
    if (price === null) return [];
    const bps = cat && cat.price_cents > 0 ? Math.round((cat.bonus_cents * 10000) / cat.price_cents) : pkg[r.field];
    const credit = cat?.credit_cents ?? price + Math.floor((price * bps) / 10000);
    // MESITA-6768: Mesita's share is taken at the charge, so the place reads
    // what it receives now, the server's split (catalog fee_cents/place_cents).
    const feeBps = initial.fee_rates?.voucher_bps ?? initial.fee_bps ?? null;
    const explanation =
      cat?.fee_cents != null && cat.place_cents != null && feeBps !== null
        ? t("offers.explainVoucherNet", {
            pays: moneyLabel(price, currency),
            net: moneyLabel(cat.place_cents, currency),
            pct: pct(feeBps),
            fee: moneyLabel(cat.fee_cents, currency),
            gets: moneyLabel(credit, currency),
          })
        : t("offers.explainVoucher", { pays: moneyLabel(price, currency), gets: moneyLabel(credit, currency) });
    return [{ key: r.key, name: r.name, bonus: `+${pct(bps)}`, explanation }];
  });
}

export function PaymentsPanel({
  placeId,
  initial,
  back,
  bids = false,
}: {
  placeId: string;
  initial: PlacePayments;
  back: "return" | "refresh" | null;
  /** The `bids` flag (MESITA-6544): the Bid row. */
  bids?: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const [settings, setSettings] = useState<PaymentSettings>(initial.settings);
  const [cashDue, setCashDue] = useState(initial.cash_due ?? []);
  const currency = initial.currency ?? "MXN";
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [askingOff, setAskingOff] = useState<SwitchKey | null>(null);
  const [busy, setBusy] = useState<SwitchKey | "stripe" | null>(null);
  // The cash row being marked received (MESITA-4900: one request per tap).
  const [receiving, setReceiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(back === "refresh" ? t("offers.stripeExpired") : null);
  const { account, can_edit: canEdit } = initial;
  const testMode = offersTestBand(initial);
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const pending = !canEdit || busy !== null;
  // The Turn off box keeps Tab inside it and gives focus back on close (MESITA-6029).
  const offBox = useRef<HTMLDivElement | null>(null);
  useModalKeys(offBox, askingOff !== null, () => setAskingOff(null));
  // Step 1: the Stripe Account takes cards in the server's mode.
  const takesCards = stripeTakesCards(initial);
  // Step 2: the Credit Account signed at the current terms version. Both
  // modules active: only then can a voucher switch on.
  const modulesOn = takesCards && contract.signed;
  const anyVoucherOn = OFFER_KEYS.some((k) => settings[k]);
  // The same rule the server sells by (money-state, one source).
  const state = offersSaleState(settings, account);
  const [sale, setSale] = useState({ on: initial.vouchers_on_sale, why: initial.vouchers_paused });
  // No approved, live credit line (`no_line`, MESITA-5880): only an invitation.
  const noLine = sale.why === "no_line";
  const atLimit = sale.why === "limit" || (sale.why === undefined && !!creditLimit && creditLimit.limit_cents !== null && creditLimit.outstanding_cents >= creditLimit.limit_cents);
  const onSale = sale.on ?? (state.vouchers_on_sale && !atLimit);

  /** Everything the server holds now: after an unknown outcome, and when
   *  Accounts moves (a signature, a line). */
  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setSettings(r.data.settings);
    setCashDue(r.data.cash_due ?? []);
    setCreditLimit(r.data.credit_limit ?? null);
    setSale({ on: r.data.vouchers_on_sale, why: r.data.vouchers_paused });
    if (r.data.contract) setContract(r.data.contract);
    return r.data;
  }

  // Bill: the bill by card through Mesita (`pay_cards`, MESITA-6656). Read
  // as stored (absent is Off); On needs Stripe; Mesita's own switch
  // (`admin_pay_off`) locks it.
  const payBill = payBillSwitch(settings);
  const cardsOn = settings[CARDS_KEY] === true;
  const bidsOn = settings[BIDS_KEY] !== false;
  const rates = initial.fee_rates;

  /** One switch: one key a call (MESITA-5134). */
  async function setOffer(key: SwitchKey, enabled: boolean) {
    setBusy(key);
    setError(null);
    try {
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

  async function stripe(act: StripeAct) {
    const asks = stripeAsks(account, act);
    if (asks && !window.confirm(t(asks))) return;
    setBusy("stripe");
    setError(null);
    const r = await openStripe(placeId, act, "payments");
    if (!r.ok) {
      setBusy(null);
      return setError(r.error);
    }
    if (r.data.url) return window.location.assign(r.data.url);
    // Kept (MESITA-7108): the server's answer redraws the page.
    await refetch();
    router.refresh();
    setBusy(null);
  }

  /** A link to the row that fixes a lock (Accounts, below). */
  const step = (text: string, href: string) => (
    <a className="underline underline-offset-2" href={href}>
      {text}
    </a>
  );
  const toggle = (key: SwitchKey, on: boolean, ask = true) => () => (on && ask ? setAskingOff(key) : void setOffer(key, !on));

  const rows: SwitchRow[] = [
    {
      key: CARDS_KEY,
      kind: "bill",
      name: PAYMENT_NAMES.bill,
      explanation: t("offers.explainBill"),
      feeBps: rates?.bill_bps ?? null,
      on: cardsOn,
      locked: pending || (!cardsOn && (!takesCards || payBill.byMesita)),
      saving: busy === CARDS_KEY,
      onToggle: toggle(CARDS_KEY, cardsOn),
    },
    ...voucherSwitchRows(initial, t).map((v): SwitchRow => {
      const isOn = settings[v.key] === true;
      return {
        ...v,
        kind: "voucher",
        feeBps: rates?.voucher_bps ?? initial.fee_bps ?? null,
        on: isOn,
        // Off is always allowed; On needs both modules.
        locked: pending || (!isOn && !modulesOn),
        saving: busy === v.key,
        onToggle: toggle(v.key, isOn),
      };
    }),
    ...(bids
      ? [
          {
            key: BIDS_KEY,
            kind: "bid" as const,
            name: PAYMENT_NAMES.bid,
            explanation: t("offers.explainBid"),
            feeBps: rates?.bid_bps ?? null,
            on: bidsOn,
            locked: pending,
            saving: busy === BIDS_KEY,
            // Off needs no confirm: it stops new bids only (MESITA-6544).
            onToggle: toggle(BIDS_KEY, bidsOn, false),
          },
        ]
      : []),
  ];

  // Why a switch can't turn on, in step order; then why vouchers that are On don't sell.
  const notes: React.ReactNode[] = [];
  // MESITA-7108: after a handover one line says what pauses and who resumes it.
  const handover = account.state === "confirm" ? "stripe" : takesCards && contract.new_owner ? "sign" : null;
  if (handover) notes.push(handover === "stripe" ? step(t("offers.newOwnerStripe"), "#stripe-account") : step(t("offers.newOwnerSign"), "#loyalty-cards-agreement"));
  else if (!takesCards) notes.push(step(t("offers.needStripe"), "#stripe-account"));
  else if (!contract.signed) notes.push(step(t("offers.needAgreement"), "#loyalty-cards-agreement"));
  if (payBill.byMesita) notes.push(t("offers.payBillByMesita"));
  if (anyVoucherOn && !onSale && !handover) {
    notes.push(
      noLine ? (
        <span data-offers-no-line>
          {t("offers.pausedNoLine")} {step(t("offers.pausedNoLineLink"), "#credit-lines")}.
        </span>
      ) : atLimit && creditLimit ? (
        <span>
          {t("offers.pausedLimit", { amount: moneyLabel(creditLimit.outstanding_cents, creditLimit.currency) })} {step(t("offers.pausedLimitLink"), "#credit-lines")}.
        </span>
      ) : sale.why === "guarantor" ? (
        step(t("guarantor.paused"), "#guarantor")
      ) : sale.why === "paused" ? (
        t("offers.pausedMesita")
      ) : (
        <span>
          {t("offers.pausedStripe")} {step(t("offers.pausedStripeLink"), "#stripe-account")}
        </span>
      ),
    );
  }

  const offName = askingOff === CARDS_KEY ? PAYMENT_NAMES.bill : OFFER_ROWS.find((r) => r.key === askingOff)?.name ?? PAYMENT_NAMES.bid;

  return (
    <>
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}

      {/* SWITCHES */}
      <div id="prepaid-vouchers" className="min-w-0 scroll-mt-24">
        <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
          <section aria-labelledby="payments-switches" id="offers" data-place-state="offers">
            <h2 id="payments-switches" className={cn(CARD_TITLE_CLASS, "px-4 pt-4.5 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4")}>
              {t("offers.switchesTitle")}
            </h2>
            {notes.length > 0 ? (
              <div className="bg-status-amber border-hairline space-y-1 border-t px-4 py-3 sm:px-6" data-offers-paused>
                {notes.map((n, i) => (
                  <p key={i} className={WAITING}>
                    {n}
                  </p>
                ))}
              </div>
            ) : null}
            <div className="border-hairline border-t">
              <SwitchesTable rows={rows} />
            </div>
            {/* A cash payment still waiting for Received: only if one exists. */}
            {cashDue.length > 0 ? (
              <ul className="divide-hairline border-hairline divide-y border-t" data-cash-due>
                {cashDue.map((row) => (
                  <li key={row.attempt_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm sm:px-6">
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
          </section>
        </Card>
      </div>


      {/* ACCOUNTS */}
      <AccountsCard
        placeId={placeId}
        initial={initial}
        onChange={() => void refetch()}
        stripeRow={<StripeRow account={account} opening={busy === "stripe"} disabled={pending} onAct={(act) => void stripe(act)} />}
      />

      {/* ACTIVITY */}
      <ActivityBanner placeId={placeId} />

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
              {t("offers.turnOffTitle", { name: offName })}
            </h2>
            <p className="text-muted-foreground mt-2">{askingOff === CARDS_KEY ? t("offers.turnOffPayCards") : t("offers.turnOffVoucher")}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET)} autoFocus onClick={() => setAskingOff(null)}>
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
      {/* Back from Stripe's setup and the account is not ready yet (MESITA-5661). */}
      {back === "return" && account.state !== "ready" && !error ? <p className="text-muted-foreground text-sm">{t("onboard.stripeChecking")}</p> : null}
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
