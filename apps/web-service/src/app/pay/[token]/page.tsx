"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { TEST_BAND_TEXT } from "@mesita/place-profile/lib/test-band";
import { BillEntry, WaiterHeader } from "@/components/BillEntry";
import { Bones } from "@/components/Bones";
import { useT } from "@/i18n/I18nProvider";
import { refusalText } from "@/i18n/words";
import { CANCEL_WAIT_MS, CancelPicker, CancelX, type Clock, clockOf, ReconnectingLine, TicketTimer, withinMs } from "@/components/TicketClock";
import { LISTEN_READ_MS, useBillLive } from "@/lib/bill-live";
import { awayBill, type BillDraft, type CancelWhy, closeBill, getBill, keepBillDraft, keepBillStaff, openBill, readBillDraft, SCAN_NEEDED, sendBill, signIn, type Staff, type Typing } from "@/lib/bill-api";

// /pay/<token> — the waiter scanned a guest's Mesita QR: the scan is the key.
// On load the page signs in by the QR (service-sign-in) and opens the bill
// (service-bill-open), and the keys are up: the bill and its tip on one page,
// and Send. Whose bill it is stands in the header, by first name. Nothing about the phone is kept here (its pairing is waiter-phone.ts). The
// ticket's 10-minute clock starts at the scan: from the first read the page
// counts it and reads the ticket, and any ending opens the bill's own screen,
// which says why and offers Send again.
//
// LISTENING: when the read answers a `topic`, the page joins it
// (useBillLive): the digits go to the guest as `typing` events and every
// change re-reads. One read every 5 s stays either way (the safety net and
// the waiter's heartbeat).

type Found = { billId: string; staff: Staff; version: number; currency: string; place: string | null; name: string | null; testMode: boolean };

export default function ScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const t = useT();
  const [start, setStart] = useState<BillDraft | undefined>();
  const [view, setView] = useState<"start" | "refused" | "type">("start");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState<"start" | "send" | "cancel" | null>("start");
  // The refusal or lost call the screen says, in the waiter's language.
  const [error, setError] = useState<string | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const keepTicket = useCallback(() => setCancelling(false), []);
  // The bill's Realtime topic, from the newest read; null: the 5 s read alone.
  const [topic, setTopic] = useState<string | null>(null);
  const kick = useRef<(() => void) | null>(null);
  const onChange = useCallback(() => kick.current?.(), []);
  const live = useBillLive(view === "type" ? topic : null, onChange);
  const listening = live.joined;
  const liveTyping = live.typing;

  // THE GUEST WATCHES IT BEING TYPED over the bill's topic: each change as a
  // `typing` event, at most 10 a second. Off the topic the digits go nowhere
  // and the guest sees the bill once it is sent.
  const typing = useRef<Typing>({ bill_cents: 0, tip_cents: 0, step: "bill" });
  const onTyping = useCallback((bill_cents: number, tip_cents: number, step: "bill" | "tip") => {
    typing.current = { bill_cents, tip_cents, step };
    liveTyping(typing.current);
  }, [liveTyping]);
  const billId = found?.billId ?? null;
  const onType = useCallback((bill: number, tip: number, step: "bill" | "tip", pct: number | null) => {
    onTyping(bill, tip, step);
    if (billId && bill > 0) keepBillDraft(billId, { bill, tip, pct });
  }, [billId, onTyping]);
  // Just joined on the keys: the guest hears the keypad as it stands (zeros
  // at first), so their phone moves off the QR.
  useEffect(() => {
    if (listening && view === "type") liveTyping(typing.current);
  }, [listening, view, liveTyping]);

  const go = useCallback((billId: string, staff: Staff) => {
    keepBillStaff(billId, staff);
    router.replace(`/bill/${billId}`);
  }, [router]);

  // THE TICKET LIVES: read while the keys are up. On the
  // topic every change reads now; on or off it, one read every 5 s. A Send or
  // a cancel in flight answers for itself.
  const quiet = useRef(false);
  useEffect(() => {
    quiet.current = busy === "send" || busy === "cancel";
  }, [busy]);
  const polled = view === "type" ? found : null;
  useEffect(() => {
    if (!polled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // One read at a time; a change that lands during one reads again after it.
    let reading = false;
    let again = false;
    const loop = async () => {
      clearTimeout(timer);
      if (reading) {
        again = true;
        return;
      }
      reading = true;
      try {
        if (document.visibilityState === "visible" && !quiet.current) {
          const r = await getBill(polled.staff, polled.billId);
          if (!alive) return;
          if (r !== "failed" && !quiet.current) {
            // Only a bill that is gone or a key that is needed leaves the keys;
            // any other refusal reads like a lost read.
            if ("refused" in r) {
              if (r.code === "gone" || r.code === SCAN_NEEDED) return go(polled.billId, polled.staff);
            } else {
              const readAt = Date.now();
              setClock((c) => clockOf(r.bill.deadline_at ?? r.bill.expires_at, r.server_time, readAt, c));
              setTopic(r.bill.topic ?? null);
              if (r.bill.state !== "open") return go(polled.billId, polled.staff);
            }
          }
        }
      } finally {
        reading = false;
      }
      if (!alive) return;
      if (again) {
        again = false;
        return void loop();
      }
      timer = setTimeout(() => void loop(), LISTEN_READ_MS);
    };
    const now = () => void loop();
    kick.current = now;
    timer = setTimeout(now, 500);
    // A LOCKED PHONE DOES NOT END A CHECKOUT: the waiter is
    // watched while typing, and the loop reads only on screen, so locking the
    // phone sends one away read: the server excuses the waiter for its lock
    // allowance. Back on screen, read at once.
    const onShow = () => {
      if (document.visibilityState === "visible") return now();
      awayBill(polled.staff, polled.billId);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearTimeout(timer);
      if (kick.current === now) kick.current = null;
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [polled, go]);
  const say = (r: "failed" | { error: string }) => {
    setError(r === "failed" ? t("common.unreachableTap") : refusalText(r, t));
    setBusy(null);
  };

  // THE SCAN IS THE KEY: sign in by the QR, open the ticket,
  // read it. A refusal (an expired QR, a ticket over) says so; a lost
  // connection offers Try again.
  const begin = useCallback(async () => {
    const fail = (r: "failed" | { error: string }) => {
      setBusy(null);
      if (r === "failed") return setError(t("common.unreachableTry"));
      setError(refusalText(r, t));
      setView("refused");
    };
    const key = await signIn({ token });
    if (key === "failed" || "refused" in key) return fail(key);
    const staff: Staff = { place_id: key.place.id, staff_token: key.staff_token };
    const opened = await openBill(staff, { token });
    if (opened === "failed" || "refused" in opened) return fail(opened);
    const read = await getBill(staff, opened.bill_id);
    if (read === "failed" || "refused" in read) return fail(read);
    setClock(clockOf(read.bill.deadline_at ?? read.bill.expires_at, read.server_time, Date.now(), null));
    setTopic(read.bill.topic ?? null);
    setBusy(null);
    // A bill already sent, accepted or over: its own screen, never typed again.
    if (read.bill.state !== "open") return go(opened.bill_id, staff);
    setFound({ billId: opened.bill_id, staff, version: read.bill.version, currency: read.bill.currency, place: read.place.name ?? key.place.name, name: read.guest_name ?? null, testMode: read.bill.test_mode === true });
    setStart(readBillDraft(opened.bill_id));
    setView("type");
  }, [token, go, t]);
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void begin();
  }, [begin]);
  const retry = () => {
    setBusy("start");
    setError(null);
    void begin();
  };

  async function send(bill: number, tip: number) {
    if (!found || busy) return;
    setBusy("send");
    setError(null);
    const bill_tip = { bill_cents: bill, tip_cents: tip };
    let at = found;
    let r = await sendBill(at.staff, { bill_id: at.billId, version: at.version, ...bill_tip });
    // The old "expired" answer only: a new one, sent once. A ticket that
    // ended ("ended") is never reopened silently: its screen says why, with
    // Send again.
    if (r !== "failed" && "refused" in r && r.code === "expired") {
      const old = await getBill(at.staff, at.billId);
      if (old !== "failed" && !("refused" in old) && old.bill.state === "expired") {
        const next = await openBill(at.staff, { again_bill_id: at.billId });
        const fresh = next === "failed" || "refused" in next ? next : await getBill(at.staff, next.bill_id);
        if (fresh === "failed" || "refused" in fresh) return say(fresh);
        at = { ...at, billId: fresh.bill.id, version: fresh.bill.version };
        if (fresh.bill.state !== "open") return go(at.billId, at.staff);
        setFound(at);
        r = await sendBill(at.staff, { bill_id: at.billId, version: at.version, ...bill_tip });
      }
    }
    if (r === "failed") return say(r);
    if ("refused" in r) {
      // Accepted, changed or over, or a new key is needed (the bill's screen
      // signs in again by its id): the bill's own screen says it.
      if (["accepted", "stale", "expired", "ended", "gone", SCAN_NEEDED].includes(r.code)) return go(at.billId, at.staff);
      return say(r);
    }
    // Sent: the draft stays in the tab, so a bill the guest sends back opens
    // as it was typed.
    if (at.billId !== found.billId) keepBillDraft(found.billId, null);
    go(at.billId, at.staff);
  }

  /** The ✕'s reason: ends the ticket for both sides with
   *  why; the bill's screen says so and names the reason. No answer in 5 s:
   *  back to the keys, "Couldn't cancel", ✕ enabled. */
  async function cancelTicket(why: CancelWhy) {
    if (!found || busy) return;
    setBusy("cancel");
    setError(null);
    const r = await withinMs(closeBill(found.staff, found.billId, why), CANCEL_WAIT_MS);
    setBusy(null);
    setCancelling(false);
    if (r === "late" || r === "failed") return setError(t("cancel.failed"));
    // Cancelled, or paid, confirming, ended: the bill's own screen says which.
    go(found.billId, found.staff);
  }

  // The QR expired or the ticket is over: the server's words.
  if (view === "refused") {
    return (
      <main className="proof pay-end" data-scan="refused">
        <h1>{t("scan.noBill")}</h1>
        <p className="proof-line">{error ?? t("scan.scanAgain")}</p>
      </main>
    );
  }
  if (view === "start") {
    return busy === "start" ? (
      <main className="proof" data-scan="start">
        <Bones label={t("common.opening")} />
      </main>
    ) : (
      <main className="proof" data-scan="start">
        <p className="proof-status" role="alert">
          {error ?? t("common.unreachableTry")}
        </p>
        <button type="button" onClick={retry}>
          Try again
        </button>
      </main>
    );
  }
  const timer = <TicketTimer clock={clock} />;
  const cancelX = <CancelX disabled={busy !== null} onOpen={() => setCancelling(true)} />;
  const confirm = <CancelPicker open={cancelling} waiting={busy === "cancel"} onKeep={keepTicket} onCancel={(why) => void cancelTicket(why)} />;
  // THE GUEST LEFT THE TOPIC: amber; it ends nothing.
  const away = live.guestAway ? <ReconnectingLine closesInS={null} readAtMs={0} /> : null;
  const top = (
    <>
      {found?.testMode ? (
        <p className="test-band" role="status" data-test-band>
          {TEST_BAND_TEXT}
        </p>
      ) : null}
      {away}
    </>
  );
  return (
    <>
      <BillEntry
        currency={found?.currency ?? null}
        start={start}
        onTyping={onType}
        busy={busy === "send"}
        error={error}
        onSend={(bill, tip) => void send(bill, tip)}
        header={<WaiterHeader place={found?.place ?? t("common.aPlace")} name={found?.name ?? null} timer={timer} cancel={cancelX} busy={busy !== null} />}
        top={top}
      />
      {confirm}
    </>
  );
}
