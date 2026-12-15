"use client";

import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { TEST_BAND_TEXT } from "@mesita/place-profile/lib/test-band";
import { isRefused, keepBillDraft, keepBillStaff, openBill, readBillDraft, receiveBill, sendBill, unreceiveBill } from "@/lib/bill-api";
import { BillEntry, TimerOutcome, WaiterSteps } from "@/components/BillEntry";
import { Bones } from "@/components/Bones";
import { CancelPicker, CancelX, ReconnectingLine, TicketTimer } from "@/components/TicketClock";
import { useT } from "@/i18n/I18nProvider";
import { mmss, reasonLabel } from "@/i18n/words";
import { billTopicOrNull } from "@/lib/bill-live";
import { XIcon } from "@/components/icons";
import { GuestWho, TicketLines, type TicketLine } from "./BillTicket";
import { useBillSession } from "./useBillSession";

// /bill/<id> — the waiter's bill after it is sent, drawn by its state:
//
//   open, declined   Bill and Tip again (declined: "The guest declined"), Send bill
//   sent       Guest paid me $X (Receive), Edit, Cancel; once tapped, waiting
//              for the guest, Undo
//   accepted   the guest already paid on their phone: Receive $X closes it
//   confirming the payment is going through: no ✕, no clock
//   card       (tender card) the guest pays by card through Mesita: "Paid by
//              card · MX$X", nothing to collect, no Receive; Stripe's answer
//              closes it
//   paid       the green receipt and Done; another guest scans their own QR
//   cancelled, expired   the red "Checkout ended" with why, Send again
//
// Every live screen but confirming shows the ticket's 10-minute clock and its
// ✕; the clock is the server's, counted with its skew.
//
// LISTENING: when the read answers a `topic`, the page joins it (useBillLive)
// and re-reads on every change; one read every 5 s stays either way (the
// safety net and the waiter's heartbeat).
//
// The tip is never picked for the guest. The waiter sees the guest's first
// name and photo, never the balance. Every peso is the server's.
//
// WORDS: explanations read from the catalogs in the waiter's language;
// buttons, the step bar and the statuses (Paid, Ready, Waiting, Confirming…)
// stay English in every language.

// The page's state and calls are useBillSession.ts; the ticket's who and
// lines are BillTicket.tsx.

export function BillScreen({ billId }: { billId: string }) {
  const router = useRouter();
  const t = useT();
  const {
    read, gone, misses, editing, setEditing, busy, error, setError, cancelling, setCancelling,
    clock, readAt, finished, setFinished, armedAt, now, why, setWhy, whyClose, live, onTyping,
    run, cancelTicket, keepTicket,
  } = useBillSession(billId);

  if (gone) {
    return (
      <main className="proof pay-end" data-bill="gone">
        <h1>{t("gone.title")}</h1>
        <p className="proof-line">{t("scan.scanAgain")}</p>
      </main>
    );
  }
  if (!read) {
    return (
      <main className="proof" data-bill="loading">
        {misses >= 2 ? <p className="proof-status">{t("common.reconnecting")}</p> : null}
        <Bones label={t("common.opening")} />
      </main>
    );
  }

  const { bill, place, guest_photo: photo, guest_name: guestName } = read;
  const m = (c: number) => moneyLabel(c, bill.currency);
  const placeName = place.name ?? t("common.aPlace");
  const total = (bill.bill_cents ?? 0) + bill.tip_cents;
  const band = bill.test_mode ? (
    <p className="test-band" role="status" data-test-band>
      {TEST_BAND_TEXT}
    </p>
  ) : null;
  // THE GUEST'S PHONE IS QUIET: said before the ticket ends.
  const q = bill.other_quiet ?? null;
  // ON THE TOPIC: one amber line, the guest gone from the topic, the server
  // saying their phone is quiet, or this page's own reads failing; with the
  // server's countdown when it gives one. Off it: "may close" after two lost
  // reads, and the server's quiet line with its countdown.
  const onTopic = !!billTopicOrNull(bill.topic);
  const reconnecting = onTopic ? (
    live.guestAway || q || misses >= 1 ? <ReconnectingLine closesInS={q?.closes_in_s ?? null} readAtMs={readAt} /> : null
  ) : misses >= 2 ? (
    <p className="proof-status" role="status">{t("live.mayClose")}</p>
  ) : null;
  const quiet = q && !onTopic ? (
    <p className="proof-status warn" role="status" data-other-quiet>
      {q.closes_in_s > 0 ? t("live.quiet", { name: guestName ?? t("common.theGuest"), time: mmss(q.closes_in_s) }) : t("live.quietNow", { name: guestName ?? t("common.theGuest") })}
    </p>
  ) : null;
  const alert = error ? (
    <p className="proof-status warn" role="alert">
      {error}
    </p>
  ) : null;
  const who = <GuestWho photo={photo} name={guestName ?? t("common.guest")} place={placeName} />;
  // ONE TICKET, the guest's own: a solid top with who and how much, its lines
  // under it.
  const ticket = (tone: "ink" | "green", words: React.ReactNode, amount: string, lines: TicketLine[]) => (
    <section className="tk">
      <div className={`tk-top${tone === "green" ? " tk-green" : ""}`}>
        {who}
        <p className="tk-words" role="status">
          {words}
        </p>
        <p className="tk-amount">{amount}</p>
      </div>
      <TicketLines lines={lines} />
    </section>
  );
  const dots = (
    <span className="tk-dots" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  );
  const took = bill.took_cents ?? null;
  const billLine = { label: t("ticket.bill"), value: m(bill.bill_cents ?? 0) };
  const tipLine = bill.tip_cents > 0 ? [{ label: t("ticket.tip"), value: m(bill.tip_cents) }] : [];
  const creditLine = bill.credit_cents > 0 ? [{ label: t("ticket.credits"), value: `−${m(bill.credit_cents)}`, good: true }] : [];
  // A card bill (tender card) is paid by Stripe, never at the table.
  const byCard = bill.tender === "card";
  const cardCents = bill.card_cents ?? 0;
  const cardLine = byCard ? [{ label: t("ticket.paidByCard"), value: m(cardCents) }] : [];
  const detailLines: TicketLine[] = [billLine, ...creditLine, ...tipLine, ...cardLine];
  const sendAgain = () =>
    run("again", async (s) => {
      const r = await openBill(s, { again_bill_id: billId });
      if (r !== "failed" && !isRefused(r)) {
        keepBillStaff(r.bill_id, s);
        router.replace(`/bill/${r.bill_id}`);
      }
      return r;
    });

  // DONE: the page closes itself. A browser closes only a page it opened from
  // another: where it won't, this says so.
  if (bill.state === "paid" && finished) {
    return (
      <main className="proof pay-end" data-bill="done">
        <h1>{t("done.title")}</h1>
        <p className="proof-line">{t("done.close")}</p>
      </main>
    );
  }

  // PAID.
  if (bill.state === "paid") {
    const collected = bill.outside_cents ?? 0;
    // RECEIPT.
    return (
      <main className="wp" data-bill="paid">
        <WaiterSteps at="Receipt" guest timer={<TimerOutcome label="Paid" tone="green" />} />
        {band}
        {ticket("green", "Paid", m(total), [
          ...detailLines,
          // A card bill's line is already in detailLines: nothing was collected here.
          ...(byCard ? [] : [{ label: t("ticket.collectedAtTable"), value: m(collected) }]),
        ])}
        {/* Friends who split: each shows their own QR. */}
        <p className="wp-line wp-center">{t("done.another")}</p>
        <div className="wp-space" />
        <button
          type="button"
          className="wp-go"
          onClick={() => {
            keepBillStaff(billId, null);
            setFinished(true);
            window.close();
          }}
        >
          Done
        </button>
      </main>
    );
  }

  // CHECKOUT ENDED: the whole screen in the catalog's red: money first, then
  // "Checkout ended" and why (the stored reason's staff label), then the line
  // to scan the QR again, and Send again (a new ticket, a new 10 minutes). It
  // stays until Send again or the page is left.
  if (bill.state === "cancelled" || bill.state === "expired") {
    const why =
      reasonLabel(bill.cancel_reason, t) ??
      t(bill.ended_by === "waiter" ? "ended.why.youCancelled"
        : bill.ended_by === "guest" ? "ended.why.guestCancelled"
        : bill.ended_by === "timer" || bill.state === "expired" ? "ended.why.timeRanOut"
        : bill.left_by === "guest" ? "ended.why.guestLeft"
        : bill.left_by === "waiter" ? "ended.why.youLeft"
        : bill.not_mine ? "ended.why.notMine"
        : "ended.why.closed");
    return (
      <main className="proof pay-end pay-red" data-bill={bill.state} data-ended-reason={bill.cancel_reason ?? undefined}>
        {band}
        {/* Cash may already have changed hands: that comes first. */}
        {took !== null && took > 0 ? (
          <p className="proof-status warn" role="alert" data-took>
            {t("ended.took", { amount: m(took) })}
          </p>
        ) : null}
        <h1>{t("ended.title")}</h1>
        <p className="proof-line pay-red-reason" data-ended-why>
          {why}
        </p>
        {/* Nothing is charged on a ticket that ended. */}
        <p className="proof-line" data-ended-money>
          {took !== null && took > 0 ? t("ended.nothingChargedTook") : t("ended.nothingCharged")}
        </p>
        {/* A line, not a button: the page cannot open the
            camera; the phone's own camera scans the guest's QR. */}
        <p className="proof-line pay-red-scan">
          {t("scan.scanAgain")}
        </p>
        {alert}
        <button type="button" style={{ marginTop: 16, alignSelf: "stretch" }} disabled={busy !== null} onClick={() => void sendAgain()}>
          {busy === "again" ? "Opening…" : "Send again"}
        </button>
      </main>
    );
  }

  const confirm = <CancelPicker open={cancelling} waiting={busy === "cancel"} onKeep={keepTicket} onCancel={(why) => void cancelTicket(why)} />;
  const timer = <TicketTimer clock={clock} />;
  const cancelX = <CancelX disabled={busy !== null} onOpen={() => setCancelling(true)} />;

  // THE HANDSHAKE: the page waits for both sides to confirm, in either order.
  // The other person's tap is the second check: nothing is asked twice.
  if ((bill.state === "sent" && !editing) || bill.state === "accepted" || bill.state === "confirming") {
    const due = bill.outside_cents ?? 0;
    const guest = guestName ?? t("common.theGuest");
    const guestReady = bill.state !== "sent";
    const ready = bill.waiter_ready === true || bill.state === "confirming";
    const changed = took !== null && !ready && took !== due;
    const side = (who: string, on: boolean) => (
      <span className={`hs-side${on ? " hs-on" : ""}`} data-ready={on}>
        <i aria-hidden>{on ? "✓" : "…"}</i>
        <b>{who}</b>
        <span>{on ? "Ready" : "Waiting"}</span>
      </span>
    );
    const waiting = ready && !guestReady;
    const confirming = bill.state === "confirming";
    return (
      <main className="wp" data-bill="handshake" data-ready={ready}>
        {/* Confirming: the payment is going through, so no ✕ and no clock:
            its outcome word instead. */}
        <WaiterSteps
          at="Payment"
          end={confirming ? null : cancelX}
          guest
          timer={confirming ? <TimerOutcome label="Confirming…" tone="amber" /> : timer}
        />
        {band}
        {reconnecting}
        {quiet}
        <section className="tk tk-open" data-pay-amount>
          {who}
          <p className="tk-say" role="status">
            {byCard ? t("ticket.cardSay", { amount: m(cardCents) }) : waiting ? <>{t("ticket.waitingFor", { name: guest })} {dots}</> : due > 0 ? t("ticket.collect") : t("ticket.nothing")}
          </p>
          <div className="tk-box" data-tender={bill.tender ?? undefined}>
            <p className="tk-amount">{m(byCard ? 0 : due)}</p>
          </div>
          <button type="button" className="tk-why" aria-haspopup="dialog" onClick={() => setWhy(true)}>
            Why?
          </button>
          {why
            ? createPortal(
                <div className="why-modal" role="dialog" aria-modal="true" aria-label="Why?">
                  <button type="button" className="why-back" aria-label="Close" onClick={() => setWhy(false)} />
                  <div className="why-card">
                    <div className="why-head">
                      <h2>Why?</h2>
                      <button ref={whyClose} type="button" className="why-x" aria-label="Close" onClick={() => setWhy(false)}>
                        <XIcon className="pay-icon" />
                      </button>
                    </div>
                    <TicketLines lines={detailLines} />
                  </div>
                </div>,
                document.body,
              )
            : null}
        </section>
        <div className="hs" role="status">
          {side(t("ticket.you"), ready)}
          <span className={`hs-line${ready || guestReady ? " hs-on" : ""}`} aria-hidden />
          {side(guest, guestReady)}
        </div>
        {changed ? (
          <p className="proof-status warn" role="status">
            {t("ticket.changed", { took: m(took), due: m(due) })}
          </p>
        ) : null}
        {alert}
        <div className="wp-space" />
        {waiting ? <p className="wp-line wp-center hs-warn">{t("ticket.notDone", { name: guest })}</p> : null}
        {confirm}
        {confirming ? (
          <p className="wp-line wp-center">
            {/* Past the review cap Mesita settles it by hand. */}
            {bill.checking ? t("ticket.checking") : t("ticket.inProgress")}
          </p>
        ) : null}
        {byCard ? null : waiting ? (
            <div className="wp-actions wp-half">
              <button type="button" className="wp-no" disabled={busy !== null} onClick={() => setCancelling(true)}>
                Cancel
              </button>
              <button type="button" className="wp-no" disabled={busy !== null} onClick={() => void run("undo", (s) => unreceiveBill(s, billId))}>
                {busy === "undo" ? "Undoing…" : "Undo"}
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                className="wp-go wp-yes hs-go"
                disabled={busy !== null || ready || confirming || now < armedAt}
                onClick={() => void run("receive", (s) => receiveBill(s, billId, bill.version))}
              >
                {busy === "receive" || confirming ? "Confirming…" : due > 0 ? `Guest paid me ${m(due)}` : "Confirm"}
              </button>
              {confirming ? null : (
                <div className={guestReady ? "" : "wp-actions wp-half"}>
                  <button type="button" className="wp-no" disabled={busy !== null} onClick={() => setCancelling(true)}>
                    Cancel
                  </button>
                  {guestReady ? null : (
                    <button type="button" className="wp-no" disabled={busy !== null} onClick={() => {
                      setError(null);
                      setEditing(true);
                    }}>
                      Edit
                    </button>
                  )}
                </div>
              )}
            </>
          )}
      </main>
    );
  }

  // TYPE THE BILL: open, declined, or an edit.
  return (
    <>
    <BillEntry
      currency={bill.currency}
      key={bill.state === "declined" ? `declined-${bill.version}` : "type"}
      start={bill.bill_cents ? { bill: bill.bill_cents, tip: bill.tip_cents } : readBillDraft(billId)}
      onTyping={onTyping}
      busy={busy === "send"}
      error={error}
      top={
        <>
          {band}
          {reconnecting}
          {bill.state === "declined" ? (
            <p className="proof-status warn" role="status">
              {t("entry.declined", { amount: m(total) })}
              {took !== null && took > 0 ? ` ${t("entry.declinedTook", { amount: m(took) })}` : ""}
            </p>
          ) : null}
        </>
      }
      onSend={(billCents, tipCents) =>
        void run("send", (st) => sendBill(st, { bill_id: billId, version: bill.version, bill_cents: billCents, tip_cents: tipCents })).then((ok) => {
          if (ok) {
            keepBillDraft(billId, null);
            setEditing(false);
          }
        })
      }
      onLeave={editing ? () => setEditing(false) : undefined}
      timer={timer}
      cancel={cancelX}
      guest
    />
    {confirm}
    </>
  );
}
