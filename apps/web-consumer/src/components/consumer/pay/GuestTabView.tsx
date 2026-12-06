"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { href } from "@/lib/routes/href";
import { navigateTo } from "@/lib/navigate";
import { BadgePercent, Banknote, ChevronRight, CircleCheck, HandCoins, Loader2, PenLine, Wallet, XCircle } from "lucide-react";
import { Skeleton } from "@/components/shared/Skeleton";
import { QRCodeSVG } from "qrcode.react";
import { SizedImg } from "@mesita/place-profile";
import { Button } from "@/components/ui/button";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { EFError } from "@/lib/api/_invoke";
import { apiCancelTab, apiGetTab, type GuestTab, TAB_REFUSAL, type TabRead, tabOutcome } from "@/lib/api/tab";
import { money } from "@/lib/api/wallet";
import { billCreditLines } from "@/lib/ticket-rows";
import { untilLabel } from "@/components/consumer/wallet/WalletLists";
import { cn } from "@/lib/utils";
import { useLocale, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";
import { useWakeLock } from "@/lib/use-wake-lock";
import { trackEvent } from "@/lib/analytics/track";
import { BAD, BOX_TINT, GOOD, MoneyRow, notPaidReason, PaySection, PayTitle, StepBody, StepFooter, StepStrip, WAIT } from "./pay-flow";
import { forgetGuestTab, networkFailure, QUIET_BUTTON_CLASS, readGuestQr, rememberGuestTab, CancelBillButtons } from "./pay-common";

// THE GUEST'S BILL (MESITA-3861), at /pay/bill/<id>, after "Show the waiter".
// MESITA-4813's steps 2 and 3:
//
//   2 Show waiter the QR and the total, then one green box "Pay the waiter"
//                 (cash or card, outside the app; none when credits paid it
//                 all), then the time left. Nothing is editable; ← goes back
//                 to Bill, Cancel bill ends the ticket. The screen stays on.
//   Confirming    a Loader and "Confirming…" while the waiter's Confirm
//                 runs.
//   3 Receipt     a green Paid with the total, the lines with their icons,
//                 the Cashback earned and when it is
//                 ready, "Confirmed by staff" ✓; Done.
//   Not paid      a red XCircle, one line why, "Nothing was paid" (never on
//                 cash), New ticket (MESITA-4524: the old ticket is done). Was Start
//                 again (the bill with everything typed).
//
// The page reads the bill every two seconds while it's open.

const POLL_MS = 2000;

/** The bill's place as the receipt draws it: the photo, and the guest's
 *  credits there (null: not known, so no "left" line). */
export type BillPlace = { photo: string | null; available_cents: number | null; pending_cents: number };

/** Product names: English in every language (MESITA-5821). */
const PREPAY_NAME: Record<string, string> = {
  voucher_200: "Small Bonus",
  voucher_1000: "Medium Bonus",
  voucher_5000: "Big Bonus",
  voucher_welcome: "Welcome Bonus",
};

/** What the header's ✕ does on this step, and what a screen reader calls it. */
export type CloseAction = { run: () => void; label: string };

export function GuestTabView({
  tab: first,
  place,
  getSupabase,
  onPayAgain,
  onDone,
  registerClose,
  registerBack,
}: {
  tab: GuestTab;
  /** The place's photo and the guest's credits there (null while it loads). */
  place: BillPlace | null;
  getSupabase: () => Parameters<typeof apiGetTab>[0];
  /** Back to the bill at this place, everything typed. */
  onPayAgain: (placeId: string) => void;
  onDone: () => void;
  /** The header's ✕ and its label (MESITA-3880, MESITA-6053): "Cancel this
   *  bill" while it waits, "Close" otherwise. */
  registerClose?: (close: CloseAction | null) => void;
  /** The header's ← (MESITA-4618): while the bill waits, back to Bill. */
  registerBack?: (back: (() => boolean) | null) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [tab, setTab] = useState(first);
  // MESITA-4813: the Cashback the paid bill earned; undefined = not read yet.
  const [back, setBack] = useState<TabRead["back"]>(undefined);
  // MESITA-4878: what prepaying would have saved.
  const [prepay, setPrepay] = useState<TabRead["prepay_tip"]>(null);
  const [qr, setQr] = useState<string | null>(() => readGuestQr(first.tab_id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // MESITA-4131: a QR that didn't come says so (it spun forever), and two
  // failed reads in a row say "Reconnecting…", the table bill's words.
  const [qrFailed, setQrFailed] = useState(false);
  const [qrTry, setQrTry] = useState(0);
  const [failedReads, setFailedReads] = useState(0);

  const m = (c: number) => money(c, tab.currency);
  const cash = tab.cash_bill_cents + tab.cash_tip_cents;
  const tip = tab.cash_tip_cents;
  const total = tab.credit_cents + cash;
  // No "You get X Cashback" while it waits: cashback is off in the MVP (MESITA-5145).
  const outcome = tabOutcome(tab);
  const signed = outcome === "paid" && !!tab.verified_at;
  // The receipt's credit lines (MESITA-5145): what credit paid, and what stays.
  const creditLines = billCreditLines({
    creditCents: tab.credit_cents,
    currency: tab.currency,
    placeName: tab.place.name ?? "this place",
    leftCents: place?.available_cents ?? null,
    pendingCents: place?.pending_cents ?? 0,
  });
  const ended = outcome === "cancelled" || outcome === "expired";
  useEffect(() => {
    if (ended) return;
    trackEvent(getSupabase(), "pay_step_view", { step: signed ? "receipt" : "sign" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signed, ended]);
  const confirming = !signed && !ended && tab.signing === true;
  const leftMs = Date.parse(tab.expires_at) - now;
  const done = signed || ended;

  // A lost QR (a new browser) is minted again, only for this guest's own bill.
  useEffect(() => {
    if (qr || done) return;
    let cancelled = false;
    void apiGetTab(getSupabase(), tab.tab_id, { remint: true })
      .then((r) => {
        if (cancelled) return;
        if (!r.qr_url) {
          setQrFailed(true);
          return;
        }
        rememberGuestTab(tab.tab_id, r.qr_url);
        setQr(r.qr_url);
      })
      .catch(() => {
        if (!cancelled) setQrFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qr, done, tab.tab_id, qrTry]);

  // The poll: every two seconds while the bill is open and the page shows.
  useEffect(() => {
    if (done) return;
    let alive = true;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState !== "visible") return;
      void apiGetTab(getSupabase(), tab.tab_id)
        .then((r) => {
          if (!alive) return;
          setFailedReads(0);
          setTab(r.tab);
          if (r.back !== undefined) setBack(r.back);
          if (r.prepay_tip) setPrepay(r.prepay_tip);
        })
        .catch(() => {
          if (alive) setFailedReads((n) => n + 1);
        });
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, tab.tab_id]);

  // A receipt opened already paid never polls: read its Cashback once.
  const needsBack = signed && back === undefined;
  useEffect(() => {
    if (!needsBack) return;
    let alive = true;
    void apiGetTab(getSupabase(), tab.tab_id)
      .then((r) => {
        if (!alive) return;
        setBack(r.back ?? null);
        setPrepay(r.prepay_tip ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsBack, tab.tab_id]);

  // A bill still open is the waiter's (MESITA-4823): /pay/code shows it.
  const router = useRouter();
  const live = !signed && !ended && !confirming;
  useEffect(() => {
    if (live) navigateTo(router, href("payCode"), { replace: true, motion: "none" });
  }, [live, router]);
  // Confirm only: the header's X asks to cancel; the other states keep Back.
  const signing = !done && !confirming;
  // The phone must not lock while the guest waits for the waiter (MESITA-4131).
  useWakeLock(signing);
  // NO ZOMBIE BILLS (Pato, 2026-11-21, MESITA-4609: "if i press the X, ask if
  // cancel bill. thats it. If you close the ticket, the ticket is gone"):
  // while the bill waits for the waiter, ✕ asks "Cancel this bill?" (Cancel
  // cancels it on the server and closes; Keep stays). Once it is done (paid,
  // cancelled, expired) ✕ just closes, and so does it while the waiter is
  // signing (money moving, no cancel; it resolves in seconds). It closed and
  // left the bill waiting before (MESITA-4600, MESITA-3908).
  const waiting = signing;
  useEffect(() => {
    if (!registerClose) return;
    registerClose(waiting ? { run: () => setConfirmCancel(true), label: "Cancel this bill" } : { run: onDone, label: "Close" });
    return () => registerClose(null);
  }, [registerClose, onDone, waiting]);

  useEffect(() => {
    if (!done) return;
    forgetGuestTab(tab.tab_id);
  }, [done, tab.tab_id]);

  // ← BACK TO BILL, A NEW TICKET (Pato, 2026-11-21, MESITA-4618: "when
  // creating ticket to pay, enable to return and just create other id for
  // the ticket"): while the bill waits for the waiter, ← cancels it on the
  // server (nothing paid, the credit released) and shows the QR again.
  async function backToBill() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiCancelTab(getSupabase(), tab.tab_id, "cancel");
      forgetGuestTab(tab.tab_id);
      onPayAgain(tab.place.id);
    } catch (e) {
      const code = e instanceof EFError ? e.code : null;
      setError((code && TAB_REFUSAL[code]) || networkFailure());
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!registerBack) return;
    if (!signing) {
      registerBack(null);
      return;
    }
    registerBack(() => {
      void backToBill();
      return true;
    });
    return () => registerBack(null);
    // backToBill reads the latest tab each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registerBack, signing, tab.tab_id]);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await apiCancelTab(getSupabase(), tab.tab_id, "cancel");
      forgetGuestTab(tab.tab_id);
      onDone();
    } catch (e) {
      const code = e instanceof EFError ? e.code : null;
      setError((code && TAB_REFUSAL[code]) || networkFailure());
      setBusy(false);
      setConfirmCancel(false);
    }
  }

  const placeName = tab.place.name ?? t("pay.code.aPlace");
  if (live) return <Skeleton className="my-4 min-h-0 w-full flex-1 rounded-2xl" aria-hidden />;

  // 7 RECEIPT (MESITA-4135, Pato: "a better design when the tickets are gone
  // ... keep the structure"). The same three
  // parts as before, green Paid, one panel of rows, Done, now under the step
  // panel ("Receipt · 6 of 6", the sixth segment shown only here): Paid carries the bill's total, Signed by staff
  // carries its check, and the footer is Done.
  if (signed) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-guest-tab="receipt">
        <PayTitle title="Receipt" />
        <StepBody className="min-h-0 flex-1">
          {/* Paid, one green row with the total (it was a full-bleed band
              140px tall; under the step panel the rows and the gift must
              still fit a small phone). No time once signed (MESITA-4133).
              The total, credits and waiter part together, the Total row's
              figure (MESITA-6057): it showed only the waiter part. */}
          <div className="flex shrink-0 items-center gap-3 rounded-2xl bg-green-700 px-4 py-3 text-left text-white" data-guest-paid>
            <CircleCheck className="h-8 w-8 shrink-0" aria-hidden />
            <h2 className="flex-1 text-xl font-semibold">Paid</h2>
            <p className="text-2xl font-semibold tabular-nums">{m(total)}</p>
          </div>
          {/* One panel (MESITA-4072): the place, the money rows, and what the
              bill earned as its last row, hairlines between. */}
          <PaySection className="divide-border divide-y text-base">
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="bg-muted h-10 w-10 shrink-0 overflow-hidden rounded-full" aria-hidden>
                {place?.photo ? <SizedImg src={place.photo} size="thumb" alt="" className="h-full w-full object-cover" /> : null}
              </span>
              <span className="min-w-0 flex-1 truncate text-base font-semibold">{placeName}</span>
            </div>
            {tab.credit_cents > 0 ? <MoneyRow icon={<Wallet />} label={t("pay.guest.paidCredits")} value={m(tab.credit_cents)} /> : null}
            {tab.cash_bill_cents > 0 ? <MoneyRow icon={<Banknote />} label={t("pay.guest.paidWaiter")} value={m(tab.cash_bill_cents)} /> : null}
            {tip > 0 ? <MoneyRow icon={<HandCoins />} label={t("pay.code.rowTip")} value={m(tip)} /> : null}
            <MoneyRow label="Total" value={m(total)} strong />
            {/* HISTORY IS HISTORY (MESITA-5145): cashback is off in the MVP, so
                only a bill accepted before the switch, with its frozen rate,
                still shows what it earned. No "none" row. */}
            {back && back.amount_cents > 0 ? (
              <MoneyRow
                className={BOX_TINT.cashback}
                icon={<BadgePercent />}
                label={t("pay.guest.cashback", { when: readyWords(back, now, t) })}
                value={`+${money(back.amount_cents, back.currency)}`}
              />
            ) : null}
            {creditLines?.left ? (
              <p className="text-muted-foreground px-4 py-3 text-sm tabular-nums" data-guest-credit-left>
                {creditLines.left}
              </p>
            ) : null}
            <MoneyRow
              icon={<PenLine />}
              label={t("pay.guest.confirmedByStaff")}
              value={<CircleCheck className={cn("h-5 w-5", GOOD)} aria-label="Confirmed" />}
            />
          </PaySection>
          {/* WHAT PREPAY WOULD HAVE SAVED (Pato, 2026-11-24, MESITA-4878).
              Every number is the server's. */}
          {prepay && PREPAY_NAME[prepay.voucher] ? (
            <button
              type="button"
              onClick={() => navigateTo(router, href("placeOffers", { id: tab.place.id }, { rewards: "prepayment" }), { motion: "drill" })}
              className="flex w-full shrink-0 items-center gap-3 rounded-2xl bg-[#00D66F]/15 px-4 py-3 text-left text-neutral-950"
              data-guest-prepay-tip
            >
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold tabular-nums">{t("pay.guest.prepaySaved", { amount: m(prepay.saving_cents) })}</span>
                <span className="block text-sm tabular-nums">
                  {t("pay.guest.prepayDeal", { name: PREPAY_NAME[prepay.voucher], price: m(prepay.price_cents), credit: m(prepay.credit_cents) })}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0" strokeWidth={2.25} aria-hidden />
            </button>
          ) : null}
        </StepBody>
        {/* The footer, always in reach. */}
        <div className="border-border -mx-4 mt-3 grid shrink-0 gap-3 border-t px-4 pt-3">
          <StepStrip at="done" />
          <Button size="lg" className="min-h-12 w-full text-base font-semibold" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  // NOT PAID.
  if (ended) {
    const reason = notPaidReason(tab.end_reason, outcome === "expired" ? "expired" : "cancelled", locale);
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-guest-tab="not-paid">
        <PayTitle title="Not paid" />
        <StepBody>
          <PaySection className="flex flex-col items-center p-4 text-center">
            <XCircle className={cn("h-10 w-10", BAD)} aria-hidden />
            <p className="mt-2 text-base">{reason}</p>
            <p className="text-muted-foreground mt-1 max-w-xs text-sm">
              {/* MESITA-4524: never "Nothing was charged" on cash the guest may have handed over. */}
              {cash > 0
                ? t("pay.guest.notConfirmed")
                : t("pay.guest.nothingPaid")}
            </p>
          </PaySection>
        </StepBody>
        <Button
          size="lg"
          className="min-h-12 w-full shrink-0 text-base font-semibold"
          onClick={() => {
            // A ticket that did not pay is done: the QR again (MESITA-4524).
            onPayAgain(tab.place.id);
          }}
        >
          New ticket
        </Button>
        <button
          type="button"
          className={cn(QUIET_BUTTON_CLASS, "mt-2 shrink-0")}
          onClick={() => {
            onDone();
          }}
        >
          Close
        </button>
      </div>
    );
  }

  // CONFIRMING.
  if (confirming) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-guest-tab="confirming">
        <PayTitle title="Confirming…" />
        <StepBody>
          <PaySection className="flex flex-col items-center p-4 text-center" data-guest-confirming>
            <div role="status" className="flex flex-col items-center">
              <Loader2 className="h-10 w-10 animate-spin motion-reduce:animate-none" aria-hidden />
              <h2 className="mt-2 text-xl font-semibold">Confirming…</h2>
              {/* MESITA-4524: past 20 s the guest may leave; the ticket still ends on its own. */}
              {tab.signing && now - Date.parse(tab.updated_at) > 20_000 ? (
                <p className="text-muted-foreground mt-2 max-w-xs text-sm">
                  {t("pay.guest.slow")}
                </p>
              ) : null}
            </div>
          </PaySection>
        </StepBody>
        <StepFooter strip={3} />
      </div>
    );
  }

  // 2 SHOW WAITER (MESITA-4654, Pato: "make this clearer … one box for qr.
  // one green box for cash … waiter confirms receive … money on bottom and
  // qr on top"): three numbered steps in the order they happen.
  //   1 Waiter scans this   the QR, the bill's total, the part not in cash.
  //   2 Hand over cash      only with a cash part: the Link-green box.
  //   3 Waiter confirms     a quiet row: waiting, the time left.
  // Without cash the confirm row is step 2 and the QR takes the room.
  const secs = Math.max(0, Math.ceil(leftMs / 1000));
  const countdown = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  // Amber only when the time is nearly out: it read as an alarm with most of
  // an hour left (MESITA-4131).
  const closing = secs <= 120;
  const reconnecting = failedReads >= 2;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-guest-tab="sign">
      {/* MESITA-4061: the same frame as every guest step. */}
      <PayTitle title="Show the waiter" back={!busy} />
      {/* FITS THE SCREEN, NEVER SCROLLS (MESITA-4102): the QR's slot takes
          the height left (up to 340px, never under 80px: a cash bill on a
          375×553 phone, Safari's bars on, needs the room, MESITA-4658). */}
      <StepBody className="min-h-0 flex-1">
        <PaySection className="flex min-h-0 flex-1 flex-col" data-guest-sign-qr-step>
          <div className="flex min-h-0 flex-1 flex-col items-center gap-1 p-3 text-center">
            {/* CLEARER (Pato, 2026-11-22, MESITA-4660: "make this clearer"):
                one instruction, the amount first, then the QR; no numbers of
                its own inside the ticket's strip. */}
            <h2 className="w-full shrink-0 text-center text-base font-semibold">{t("pay.code.showWaiter")}</h2>
            {/* The whole bill, never one part of it. */}
            <p className="shrink-0 text-2xl font-semibold tabular-nums" data-guest-sign-total>
              {m(total)}
            </p>
            {/* The part not in cash, under the total: the cash has its own step. */}
            {tab.credit_cents > 0 ? (
              <p className="text-muted-foreground shrink-0 text-sm tabular-nums" data-guest-sign-parts>
                {t("pay.guest.fromCredits", { amount: m(tab.credit_cents) })}
              </p>
            ) : null}
            <div className="flex min-h-[80px] w-full flex-1 items-center justify-center">
              <div className="flex aspect-square h-full max-h-[340px] max-w-full items-center justify-center rounded-2xl bg-white">
                {qr ? (
                  <QRCodeSVG value={qr} size={340} marginSize={0} style={{ width: "100%", height: "100%" }} title="Your bill's QR for the waiter" />
                ) : qrFailed ? (
                  <div className="flex flex-col items-center gap-3" data-guest-sign-qr-failed>
                    <p className="text-muted-foreground text-sm" role="alert">
                      {t("pay.code.qrFailed")}
                    </p>
                    <button
                      type="button"
                      className={cn(QUIET_BUTTON_CLASS, "w-auto")}
                      onClick={() => {
                        setQrFailed(false);
                        setQrTry((n) => n + 1);
                      }}
                    >
                      Try again
                    </button>
                  </div>
                ) : (
                  <Skeleton className="h-full w-full rounded-xl" />
                )}
              </div>
            </div>
            {error ? (
              <p className="text-destructive shrink-0 text-sm" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </PaySection>
        {/* PAY THE WAITER (MESITA-4618's Link green): one row, the step
            on the left, the amount large on the right. Never half the screen:
            as a half it left the QR its 120px floor and cut the total off a
            667px phone (MESITA-4658); the QR is step 1 and takes the room. */}
        {cash > 0 ? (
          <section
            className="flex shrink-0 items-center gap-3 rounded-2xl bg-[#00D66F] px-4 py-3 text-neutral-950"
            aria-label={t("pay.guest.payWaiterLabel", { amount: m(cash) })}
            data-guest-sign-cash
          >
            <span className="min-w-0 flex-1 text-left">
              <span className="block text-base leading-tight font-semibold">{t("pay.guest.payWaiter")}</span>
              <span className="block text-sm leading-tight">{t("pay.code.cashOrCard")}</span>
            </span>
            <span className="shrink-0 text-2xl font-semibold tabular-nums">{m(cash)}</span>
          </section>
        ) : null}
        {/* LAST: THE WAITER CONFIRMS (MESITA-4521: Confirm, never Sign). The
            time left lives here; an unconfirmed bill cancels with nothing
            charged. Reads failing twice: "Reconnecting…". */}
        <p className="text-muted-foreground flex shrink-0 items-center justify-center gap-2 py-1 text-sm tabular-nums" aria-label={t("pay.guest.waiterConfirms")} data-guest-sign-confirm>
          <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
          <span role="timer" aria-live="off" data-guest-sign-timer>
            {reconnecting ? (
              t("pay.reconnecting")
            ) : (
              <>
                {t("pay.guest.waitingConfirm")} · <span className={cn("font-semibold", closing && WAIT)}>{countdown}</span>
              </>
            )}
          </span>
        </p>
      </StepBody>
      <StepFooter strip={3} onCancel={() => setConfirmCancel(true)} cancelDisabled={busy} />

      <LocalDialog open={confirmCancel} onClose={() => setConfirmCancel(false)} ariaLabel={t("pay.guest.cancelTitle")}>
        <div className="p-5">
          <p className="text-base font-semibold">{t("pay.guest.cancelTitle")}</p>
          {/* WHAT COMES BACK, PART BY PART (MESITA-4106, Pato: "mention that
              you can get your credits back, but that if you paid with money
              ... your money is gone"). Cancel (consumer-bill-cancel mode
              "cancel") spends no credit; cash already in the waiter's hand is
              outside Mesita, the one loss. */}
          <ul className="mt-2 flex flex-col gap-1.5 text-sm" data-guest-cancel-parts>
            {tab.credit_cents > 0 ? (
              <li className="text-muted-foreground">{t("pay.guest.creditsStay", { amount: m(tab.credit_cents) })}</li>
            ) : null}
            {cash > 0 ? (
              <li className="text-destructive font-semibold">
                {t("pay.guest.cashGone")}
              </li>
            ) : null}
            {tab.credit_cents === 0 && cash === 0 ? <li className="text-muted-foreground">{t("pay.guest.nothingIsPaid")}</li> : null}
          </ul>
          <CancelBillButtons busy={busy} disabled={busy} onCancel={() => void cancel()} onKeep={() => setConfirmCancel(false)} />
        </div>
      </LocalDialog>
    </div>
  );
}


/** When the Cashback can be spent: "ready in 58 min", "ready" once due. */
function readyWords(back: NonNullable<TabRead["back"]>, now: number, tr: TFunction): string {
  const t = back.available_at ? Date.parse(back.available_at) : Number.NaN;
  if (!back.pending || !Number.isFinite(t)) return tr("pay.guest.ready");
  return t > now ? tr("pay.guest.readyIn", { time: untilLabel(t - now) }) : tr("pay.guest.readySoon");
}
