"use client";

import { useRouter } from "next/navigation";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { TEST_BAND_TEXT } from "@mesita/place-profile/lib/test-band";
import { isRefused, keepBillDraft, keepBillStaff, notYetBill, openBill, readBillDraft, receiveBill, sendBill } from "@/lib/bill-api";
import { BillEntry, WaiterHeader } from "@/components/BillEntry";
import { Bones } from "@/components/Bones";
import { CancelPicker, CancelX, ReconnectingLine, TicketTimer } from "@/components/TicketClock";
import { useT } from "@/i18n/I18nProvider";
import { mmss, reasonLabel } from "@/i18n/words";
import { billTopicOrNull } from "@/lib/bill-live";
import { MoneyBox, TicketLines, type TicketLine, Waiting } from "./BillTicket";
import { useBillSession } from "./useBillSession";

// /bill/<id> — the waiter's bill after it is sent, drawn by its state:
//
//   open, declined   the bill and tip again (declined: "… says the amount is
//              wrong"), Send
//   sent       the guest is choosing how to pay: nothing to collect, Edit bill;
//              after "Not yet", waiting for the guest to pay
//   accepted   the guest says they paid at the table: I received MX$X, or
//              Not yet
//   confirming the payment is going through: no ✕, no clock
//   paid       the green box and Done; another guest scans their own QR
//   cancelled, expired   the red "Checkout ended" with why, Send again
//
// THE GUEST FIRST, THEN THE WAITER: nothing here receives money before the
// guest taps "I paid". Credits pay in Mesita; what they leave is paid at the table,
// outside it: no bill is paid with a card here.
//
// Every live screen but confirming shows the ticket's 10-minute clock and its
// ✕; the clock is the server's, counted with its skew.
//
// LISTENING: when the read answers a `topic`, the page joins it (useBillLive)
// and re-reads on every change; one read every 5 s stays either way (the
// safety net and, until Send, the waiter's heartbeat).
//
// The waiter sees the guest's first name, never the balance. Every peso is
// the server's.
//
// WORDS: explanations read from the catalogs in the waiter's language;
// buttons and the statuses (Paid) stay English in every language.

// The page's state and calls are useBillSession.ts; the drawn parts are
// BillTicket.tsx.

export function BillScreen({ billId }: { billId: string }) {
  const router = useRouter();
  const t = useT();
  const {
    read, gone, misses, editing, setEditing, busy, error, setError, cancelling, setCancelling,
    clock, readAt, finished, setFinished, armedAt, now, live, onTyping,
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

  const { bill, place, guest_name: guestName } = read;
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
  const name = guestName ?? t("common.theGuest");
  const header = (timer?: React.ReactNode, cancel?: React.ReactNode, onBack?: () => void) => (
    <WaiterHeader place={placeName} name={guestName ?? null} timer={timer} cancel={cancel} onBack={onBack} busy={busy !== null} />
  );
  const credits = bill.credit_cents;
  const atTable = bill.outside_cents ?? 0;
  const lines: TicketLine[] = [
    { label: t("ticket.bill"), value: m(bill.bill_cents ?? 0) },
    ...(bill.tip_cents > 0 ? [{ label: t("ticket.tip"), value: m(bill.tip_cents) }] : []),
    ...(credits > 0 ? [{ label: t("ticket.credits"), value: m(credits), soft: true }] : []),
    ...(atTable > 0 ? [{ label: t("ticket.atTable"), value: m(atTable), soft: true }] : []),
  ];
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
    const how = atTable === 0
      ? t("paid.credits")
      : credits > 0
        ? t("paid.creditsTable", { credits: m(credits), amount: m(atTable) })
        : t("paid.table", { amount: m(atTable) });
    return (
      <main className="wp" data-bill="paid">
        {header()}
        {band}
        <MoneyBox tone="green" title="Paid" amount={m(total)} line={how} />
        <TicketLines lines={lines} />
        {/* Friends who split: each shows their own QR. */}
        <p className="wp-line wp-center">{t("done.another")}</p>
        <div className="wp-space" />
        <button
          type="button"
          className="wp-go"
          onClick={() => {
            keepBillStaff(billId, null);
            keepBillDraft(billId, null);
            setFinished(true);
            window.close();
          }}
        >
          Done
        </button>
      </main>
    );
  }

  // CHECKOUT ENDED: the red box: why (the stored reason's staff label), that
  // Mesita charged nothing, and, when the clock ran out on a bill the guest
  // may have paid at the table, how to finish it. Send again opens a new
  // ticket for the same guest, with a new 10 minutes.
  if (bill.state === "cancelled" || bill.state === "expired") {
    const timedOut = bill.ended_by === "timer" || bill.state === "expired";
    const why = timedOut
      ? t("ended.why.timeRanOut")
      : (reasonLabel(bill.cancel_reason, t) ??
        t(bill.ended_by === "waiter" ? "ended.why.youCancelled"
          : bill.ended_by === "guest" ? "ended.why.guestCancelled"
          : bill.left_by === "guest" ? "ended.why.guestLeft"
          : bill.left_by === "waiter" ? "ended.why.youLeft"
          : bill.not_mine ? "ended.why.notMine"
          : "ended.why.closed"));
    return (
      <main className="wp" data-bill={bill.state} data-ended-reason={bill.cancel_reason ?? undefined}>
        {header()}
        {band}
        <section className="tk-box tk-red" role="status">
          <h1 className="tk-title">{t("ended.title")}</h1>
          <p className="tk-line" data-ended-why>
            {why}
          </p>
          <p className="tk-line">{t("ended.nothingCharged")}</p>
          {timedOut && bill.version > 0 ? <p className="tk-line tk-gap">{t("ended.already", { name })}</p> : null}
        </section>
        {alert}
        <div className="wp-space" />
        <button type="button" className="wp-go" disabled={busy !== null} onClick={() => void sendAgain()}>
          {busy === "again" ? "Opening…" : "Send again"}
        </button>
      </main>
    );
  }

  const confirm = <CancelPicker open={cancelling} waiting={busy === "cancel"} onKeep={keepTicket} onCancel={(why) => void cancelTicket(why)} />;
  const timer = <TicketTimer clock={clock} />;
  const cancelX = <CancelX disabled={busy !== null} onOpen={() => setCancelling(true)} />;

  // SENT: the guest has it. Nothing to collect, whatever they are choosing.
  if (bill.state === "sent" && !editing) {
    return (
      <main className="wp" data-bill="sent">
        {header(timer, cancelX)}
        {band}
        {reconnecting}
        {quiet}
        <Waiting
          title={t(bill.not_received ? "wait.notPaid" : "wait.choosing", { name })}
          amount={m(total)}
          line={t(bill.not_received ? "wait.notPaidLine" : "wait.choosingLine", { name })}
        />
        {alert}
        {confirm}
        <button
          type="button"
          className="wp-go wp-no"
          disabled={busy !== null}
          onClick={() => {
            setError(null);
            setEditing(true);
          }}
        >
          Edit bill
        </button>
      </main>
    );
  }

  // THE GUEST SAYS THEY PAID at the table: the waiter answers it.
  if (bill.state === "accepted") {
    const still = busy !== null || now < armedAt;
    return (
      <main className="wp" data-bill="says-paid">
        {header(timer, cancelX)}
        {band}
        {reconnecting}
        {quiet}
        <MoneyBox tone="ink" title={t("wait.says", { name })} amount={m(atTable)} line={t("wait.how")} />
        <TicketLines lines={lines} />
        {alert}
        {confirm}
        <div className="wp-space" />
        <button type="button" className="wp-go" disabled={still} onClick={() => void run("receive", (s) => receiveBill(s, billId, bill.version))}>
          {busy === "receive" ? "Confirming…" : `I received ${m(atTable)}`}
        </button>
        <button type="button" className="wp-go wp-no" disabled={still} onClick={() => void run("not_yet", (s) => notYetBill(s, billId, bill.version))}>
          {busy === "not_yet" ? "Sending…" : "Not yet"}
        </button>
      </main>
    );
  }

  // A PAYMENT GOING THROUGH: the page turns to Paid by itself.
  if (bill.state === "confirming") {
    return (
      <main className="wp" data-bill="paying">
        {header()}
        {band}
        {reconnecting}
        <Waiting
          title={t("wait.checking")}
          amount={m(atTable || total)}
          line={t("wait.checkingLine")}
          busy
        />
        {alert}
        {confirm}
      </main>
    );
  }

  // TYPE THE BILL: open, declined, or an edit. It opens as it was typed when
  // this tab still has it, the picked percent included.
  const draft = readBillDraft(billId);
  const start = !bill.bill_cents || (draft?.bill === bill.bill_cents && draft.tip === bill.tip_cents) ? draft : { bill: bill.bill_cents, tip: bill.tip_cents };
  return (
    <>
      <BillEntry
        currency={bill.currency}
        key={bill.state === "declined" ? `declined-${bill.version}` : "type"}
        start={start}
        onTyping={onTyping}
        busy={busy === "send"}
        error={error}
        header={header(timer, cancelX, editing ? () => setEditing(false) : undefined)}
        top={
          <>
            {band}
            {reconnecting}
            {quiet}
            {bill.state === "declined" ? (
              <p className="wp-note" role="status">
                {t("entry.wrong", { name })}
              </p>
            ) : null}
          </>
        }
        onSend={(billCents, tipCents) =>
          void run("send", (st) => sendBill(st, { bill_id: billId, version: bill.version, bill_cents: billCents, tip_cents: tipCents })).then((ok) => {
            if (ok) setEditing(false);
          })
        }
      />
      {confirm}
    </>
  );
}
