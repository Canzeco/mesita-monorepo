"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { TEST_BAND_TEXT } from "@mesita/place-profile/lib/test-band";
import { awayBill, type BillStory, type CancelWhy, closeBill, getBill, keepBillStaff, openBill, readBillStaff, receiveBill, SCAN_NEEDED, sendBill, tickStory, unreceiveBill, signIn as signInBy, type BillRead, type BillState, type Refused, type Staff } from "@/lib/bill-api";
import { BillEntry, TimerOutcome, WaiterSteps } from "@/components/BillEntry";
import { Bones } from "@/components/Bones";
import { CANCEL_WAIT_MS, CancelPicker, CancelX, ReconnectingLine, type Clock, clockOf, TicketTimer, withinMs } from "@/components/TicketClock";
import { useT } from "@/i18n/I18nProvider";
import { mmss, reasonLabel, refusalText } from "@/i18n/words";
import { billTopicOrNull, LISTEN_READ_MS, useBillLive } from "@/lib/bill-live";
import { UserIcon, XIcon } from "@/components/icons";

// THE WAITER'S BILL (MESITA-4823), by its state:
//
// The waiter's Confirm and Receipt, and Bill and Tip again on an edit (MESITA-4879):
//
//   open       Bill and Tip, Send bill
//   sent       Guest paid me $X, Edit, Cancel; once tapped, waiting for the guest, Undo
//   declined   the same boxes, "The guest declined"
//   accepted   the guest already paid on their phone: Receive $X closes it
//   paid       the green screen, Next guest
//   cancelled, expired   why, Send again
//
// Every live screen but confirming shows the ticket's 10-minute clock and its
// ✕ (MESITA-5236); the clock is the server's, counted with its skew.
//
// LISTENING (MESITA-5812): when the read answers a `topic`, the page joins it
// (useBillLive) and re-reads on every change; one read every 5 s stays (the
// safety net and the waiter's heartbeat). No topic, or the join failing: the
// same 5 s read alone (MESITA-5824 took out the 200 ms and 1 s poll).
//
// The tip is never picked for the guest: None until the waiter asks. The
// waiter never reads the guest's name or balance. Every peso is the server's.
//
// WORDS (MESITA-5845): explanations read from the catalogs in the waiter's
// language; buttons, the step bar and the statuses (Paid, Ready, Waiting,
// Confirming…) stay English in every language.

const DONE: BillState[] = ["paid", "cancelled", "expired"];

/** The Receipt's Story Reward box (MESITA-5960): "Posted a Story?" and one
 *  tick while it can be given; once given, what the guest gets and when. */
function StoryTick({ story, money, busy, onTick }: { story: BillStory; money: (c: number) => string; busy: string | null; onTick: () => void }) {
  const t = useT();
  const amount = money(story.amount_cents ?? 0);
  if (story.state === "done") {
    return (
      <p className="wp-line wp-center" role="status" data-story="done">
        ✓ {t("story.done", { amount })}
      </p>
    );
  }
  return (
    <section className="wp-story" data-story="can">
      <p className="wp-line wp-center">
        <b>{t("story.title")}</b> {t("story.line")}
      </p>
      <button type="button" className="wp-no" disabled={busy !== null} onClick={onTick}>
        {busy === "story" ? t("story.saving") : t("story.tick", { amount })}
      </button>
    </section>
  );
}
export function BillScreen({ billId }: { billId: string }) {
  const router = useRouter();
  const t = useT();
  const [read, setRead] = useState<BillRead | null>(null);
  const [gone, setGone] = useState(false);
  const [misses, setMisses] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [clock, setClock] = useState<Clock | null>(null);
  const [readAt, setReadAt] = useState(0);
  const reads = useRef(0);
  const [finished, setFinished] = useState(false);
  // A bill that just changed is not received by a tap already on its way.
  const [armedAt, setArmedAt] = useState(0);
  const [now, setNow] = useState(0);
  // The itemized bill stays behind Why until the waiter asks (MESITA-4955),
  // and Why is a modal over the whole page (MESITA-4962).
  const [why, setWhy] = useState(false);
  const whyClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!why) return;
    whyClose.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWhy(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [why]);
  const stamp = useRef("");

  // Another phone, a closed tab or a 403 scan_needed: a new key by the bill's
  // id, silently (MESITA-5464, no waiter code). Refused: the bill is gone.
  // One sign-in at a time; null when none came back.
  const signingIn = useRef<Promise<Staff | null> | null>(null);
  const signIn = useCallback((): Promise<Staff | null> => {
    signingIn.current ??= (async () => {
      keepBillStaff(billId, null);
      const r = await signInBy({ bill_id: billId });
      signingIn.current = null;
      if (r === "failed") {
        setMisses((x) => x + 1);
        return null;
      }
      if ("refused" in r) {
        setGone(true);
        return null;
      }
      const s: Staff = { place_id: r.place.id, staff_token: r.staff_token };
      keepBillStaff(billId, s);
      return s;
    })();
    return signingIn.current;
  }, [billId]);
  const staff = useCallback((): Staff | null => readBillStaff(billId), [billId]);

  const refresh = useCallback(async () => {
    const s = staff() ?? (await signIn());
    if (!s) return;
    const n = ++reads.current;
    const r = await getBill(s, billId);
    // A newer read is on its way: this one is old.
    if (n !== reads.current) return;
    if (r === "failed") return setMisses((x) => x + 1);
    const readAt = Date.now();
    if ("refused" in r) {
      if (r.code === SCAN_NEEDED) {
        await signIn();
        return;
      }
      return setGone(true);
    }
    setMisses(0);
    const next = `${r.bill.state}:${r.bill.version}:${r.bill.waiter_ready === true}`;
    if (next !== stamp.current) {
      stamp.current = next;
      setArmedAt(Date.now() + 1000);
      setTimeout(() => setNow(Date.now()), 1050);
    }
    setClock((c) => clockOf(r.bill.deadline_at ?? r.bill.expires_at, r.server_time, readAt, c));
    setReadAt(readAt);
    setRead(r);
  }, [billId, signIn, staff]);

  const state = read?.bill.state ?? null;
  const stopped = gone || (state !== null && DONE.includes(state));
  // ON THE BILL'S TOPIC (MESITA-5812): every change re-reads now.
  const onChange = useCallback(() => {
    if (document.visibilityState === "visible") void refresh();
  }, [refresh]);
  const live = useBillLive(stopped ? null : read?.bill.topic, onChange);
  useEffect(() => {
    if (stopped) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (document.visibilityState === "visible") await refresh();
      if (alive) timer = setTimeout(() => void loop(), LISTEN_READ_MS);
    };
    void loop();
    // A LOCKED PHONE DOES NOT END A CHECKOUT (MESITA-5940): the loop reads
    // only on screen, so locking the phone with the bill running sends one
    // away read and the server excuses the waiter for its lock allowance.
    const onShow = () => {
      if (document.visibilityState === "visible") return void refresh();
      const s = staff();
      if (s) awayBill(s, billId);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [refresh, stopped, staff, billId]);

  /** One call at a time; whatever it answers, the screen reads the truth. A
   *  403 scan_needed signs in again and tries once more. */
  async function run(name: string, call: (s: Staff) => Promise<Refused | "failed" | { ok?: unknown } | object>): Promise<boolean> {
    if (busy) return false;
    setBusy(name);
    setError(null);
    try {
      const s = staff() ?? (await signIn());
      if (!s) {
        setError(t("common.unreachableTap"));
        return false;
      }
      let r = await call(s);
      if (r !== "failed" && "refused" in r && (r as Refused).code === SCAN_NEEDED) {
        const again = await signIn();
        if (!again) return false;
        r = await call(again);
      }
      if (r === "failed") {
        setError(t("common.unreachableTap"));
        return false;
      }
      if ("refused" in r) {
        setError(refusalText(r as Refused, t));
        await refresh();
        return false;
      }
      await refresh();
      return true;
    } finally {
      setBusy(null);
    }
  }

  /** The ✕'s reason (MESITA-5808): "Cancelling…" on it; no answer in 5 s,
   *  back with "Couldn't cancel" and the ✕ enabled. Paid, confirming or
   *  ended: the read shows which. */
  async function cancelTicket(why: CancelWhy) {
    if (busy) return;
    setBusy("cancel");
    setError(null);
    const cancel = async () => {
      const s = staff() ?? (await signIn());
      if (!s) return "failed" as const;
      const r = await closeBill(s, billId, why);
      if (r === "failed" || !("refused" in r) || r.code !== SCAN_NEEDED) return r;
      const again = await signIn();
      return again ? closeBill(again, billId, why) : ("failed" as const);
    };
    const r = await withinMs(cancel(), CANCEL_WAIT_MS);
    setBusy(null);
    setCancelling(false);
    if (r === "late" || r === "failed") return setError(t("cancel.failed"));
    if ("refused" in r && !["paid", "confirming", "ended", "gone"].includes(r.code)) setError(refusalText(r, t));
    await refresh();
  }
  const keepTicket = useCallback(() => setCancelling(false), []);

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
  // THE GUEST'S PHONE IS QUIET (MESITA-5271): said before the ticket ends.
  const q = bill.other_quiet ?? null;
  // ON THE TOPIC (MESITA-5812): one amber line, the guest gone from the
  // topic, the server saying their phone is quiet, or this page's own reads
  // failing; with the server's countdown when it gives one. Off it: as before.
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
  // ONE TICKET (Pato, 2026-11-24, MESITA-4886: "better design in those"), the
  // guest's own: a solid top with who and how much, its lines under it.
  const ticket = (tone: "ink" | "green", words: React.ReactNode, amount: string, lines: { label: string; value: string; good?: boolean }[]) => (
    <section className="tk">
      <div className={`tk-top${tone === "green" ? " tk-green" : ""}`}>
        <div className="tk-who">
          <span className="tk-photo" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photo ? <img src={photo} alt="" /> : <UserIcon className="pay-icon" />}
          </span>
          <span className="tk-names">
            <b>{guestName ?? t("common.guest")}</b>
            <span>{placeName}</span>
          </span>
        </div>
        <p className="tk-words" role="status">
          {words}
        </p>
        <p className="tk-amount">{amount}</p>
      </div>
      <ul className="tk-lines">
        {lines.map((l) => (
          <li key={l.label} className={l.good ? "tk-good" : undefined}>
            <span>{l.label}</span>
            <b>{l.value}</b>
          </li>
        ))}
      </ul>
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
  const offLines = [
    ...(bill.credit_cents > 0 ? [{ label: t("ticket.credits"), value: `−${m(bill.credit_cents)}`, good: true }] : []),
  ];
  const detailLines: { label: string; value: string; good?: boolean }[] = [billLine, ...offLines, ...tipLine];
  const sendAgain = () =>
    run("again", async (s) => {
      const r = await openBill(s, { again_bill_id: billId });
      if (r !== "failed" && !("refused" in r)) {
        keepBillStaff(r.bill_id, s);
        router.replace(`/bill/${r.bill_id}`);
      }
      return r;
    });

  // DONE (Pato, MESITA-4890: "after all done, enable to close"). A browser closes
  // only a page it opened from another: where it won't, this says so.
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
        <WaiterSteps at="Receipt" guest={read.guest_check === true} waiter={read.bill.waiter_name ?? null} timer={<TimerOutcome label="Paid" tone="green" />} />
        {band}
        {ticket("green", "Paid", m(collected), [
          ...detailLines,
        ])}
        {/* THE STORY REWARD (MESITA-5960), only while the server offers it
            (flag story_reward): the guest shows a public Story tagging the
            place and the waiter ticks it; the credit lands in 3 hours. */}
        {bill.story ? (
          <StoryTick
            story={bill.story}
            money={m}
            busy={busy}
            onTick={() =>
              void run("story", async (s) => {
                const r = await tickStory(s, billId);
                return r !== "failed" && "refused" in r && r.code === "not_available" ? { ...r, code: "story_off", error: t("story.off") } : r;
              })
            }
          />
        ) : null}
        {alert}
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

  // CHECKOUT ENDED (MESITA-5812, over MESITA-5236): the whole screen in the
  // catalog's red: money first, then "Checkout ended" and why (the stored
  // reason's staff label), then the line to scan the QR again, and Send again (a new ticket, a
  // new 10 minutes). It stays until Send again or the page is left.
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
        {/* A line, not a button (MESITA-5938): the page cannot open the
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

  // THE HANDSHAKE (Pato, 2026-11-24, MESITA-4889: "a screen that waits for both
  // sides to confirm, not sequential order, but just both sides to coincide").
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
            its outcome word instead (MESITA-5290). */}
        <WaiterSteps
          at="Payment"
          end={confirming ? null : cancelX}
          guest={read.guest_check === true} waiter={read.bill.waiter_name ?? null}
          timer={confirming ? <TimerOutcome label="Confirming…" tone="amber" /> : timer}
        />
        {band}
        {reconnecting}
        {quiet}
        <section className="tk tk-open" data-pay-amount>
          <div className="tk-who">
            <span className="tk-photo" aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {photo ? <img src={photo} alt="" /> : <UserIcon className="pay-icon" />}
            </span>
            <span className="tk-names">
              <b>{guestName ?? t("common.guest")}</b>
              <span>{placeName}</span>
            </span>
          </div>
          <p className="tk-say" role="status">
            {waiting ? <>{t("ticket.waitingFor", { name: guest })} {dots}</> : due > 0 ? t("ticket.collect") : t("ticket.nothing")}
          </p>
          <div className="tk-box">
            <p className="tk-amount">{m(due)}</p>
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
                    <ul className="tk-lines">
                      {detailLines.map((l) => (
                        <li key={l.label} className={l.good ? "tk-good" : undefined}>
                          <span>{l.label}</span>
                          <b>{l.value}</b>
                        </li>
                      ))}
                    </ul>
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
            {/* Past the review cap Mesita settles it by hand (MESITA-5274). */}
            {bill.checking ? t("ticket.checking") : t("ticket.inProgress")}
          </p>
        ) : null}
        {waiting ? (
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
      start={bill.bill_cents ? { bill: bill.bill_cents, tip: bill.tip_cents } : undefined}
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
          if (ok) setEditing(false);
        })
      }
      onLeave={editing ? () => setEditing(false) : undefined}
      timer={timer}
      cancel={cancelX}
      guest={read.guest_check === true} waiter={read.bill.waiter_name ?? null}
    />
    {confirm}
    </>
  );
}
