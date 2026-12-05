"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BillEntry, GuestCheck, guestWords } from "@/components/BillEntry";
import { Bones } from "@/components/Bones";
import { CANCEL_FAILED, CANCEL_WAIT_MS, CancelPicker, CancelX, type Clock, clockOf, ReconnectingLine, TicketTimer, withinMs } from "@/components/TicketClock";
import { LISTEN_READ_MS, useBillLive } from "@/lib/bill-live";
import { type CancelWhy, checkCode, closeBill, type CodeStep, getBill, keepBillDraft, keepBillStaff, openBill, readBillDraft, SCAN_NEEDED, sendBill, signIn, type Staff, typeBill, type Typing } from "@/lib/bill-api";

// /pay/<token> — the waiter scanned a guest's Mesita QR: the scan is the key
// (MESITA-5464): the page signs in by the QR on load. Then ONE SCREEN
// (MESITA-5793): the guest's photo and first name with the waiter's code pad
// under them, where waiter codes are on (MESITA-5773's code_step needed); a
// right code is the confirmation and opens the amount. Codes off, one "Yes,
// this is my guest". Then Bill, Tip and Send bill. Nothing about the phone is
// kept, and the code lives only in the screen's state. The ticket's 10-minute
// clock starts at the scan (MESITA-5236): from the first read the page counts
// it and polls the ticket, and any ending opens the bill's own screen, which
// says why and offers Send again.
//
// LISTENING (MESITA-5812): when the read answers a `topic`, the page joins
// it (useBillLive): the digits go to the guest as `typing` events, every
// change re-reads, and one read every 5 s stays (the safety net and the
// waiter's heartbeat). The 250 ms typing loop and the 500 ms read are not
// started. No topic, or the join failing: both loops as before.

type Found = { billId: string; staff: Staff; version: number; currency: string; name: string | null; photo: string | null; guestCheck: boolean; codeStep: CodeStep; waiter: string | null };
/** Why this page's own ended screen shows: "Not this guest", too many wrong codes, or a plain cancel. */
type EndedWhy = "not_guest" | "locked" | "plain";

export default function ScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [start, setStart] = useState<{ bill: number; tip: number } | undefined>();
  const [view, setView] = useState<"start" | "refused" | "guest" | "type" | "ended">("start");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState<"start" | "send" | "no" | "cancel" | "code" | null>("start");
  const [endedWhy, setEndedWhy] = useState<EndedWhy>("plain");
  // The code pad: each wrong or lost code clears it; a wrong one shakes it.
  const [padClear, setPadClear] = useState(0);
  const [padShake, setPadShake] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const keepTicket = useCallback(() => setCancelling(false), []);
  // The bill's Realtime topic, from the newest read; null polls.
  const [topic, setTopic] = useState<string | null>(null);
  const kick = useRef<(() => void) | null>(null);
  const onChange = useCallback(() => kick.current?.(), []);
  const live = useBillLive(view === "guest" || view === "type" ? topic : null, onChange);
  const listening = live.joined;
  const liveTyping = live.typing;

  // THE GUEST WATCHES IT BEING TYPED (MESITA-4887): every 250 ms when it
  // changed, every five while it did not, one call at a time. On the topic
  // (MESITA-5812): each change as a `typing` event, at most 10 a second.
  const typing = useRef<Typing>({ bill_cents: 0, tip_cents: 0, step: "bill" });
  const onTyping = useCallback((bill_cents: number, tip_cents: number, step: "bill" | "tip") => {
    typing.current = { bill_cents, tip_cents, step };
    liveTyping(typing.current);
  }, [liveTyping]);
  const billId = found?.billId ?? null;
  const onType = useCallback((bill: number, tip: number, step: "bill" | "tip") => {
    onTyping(bill, tip, step);
    if (billId && bill > 0) keepBillDraft(billId, { bill, tip });
  }, [billId, onTyping]);
  useEffect(() => {
    if (view === "start" || view === "guest") typing.current = { bill_cents: 0, tip_cents: 0, step: "bill" };
  }, [view]);
  const typingLoop = (view === "start" || view === "guest" || view === "type") && !listening;
  useEffect(() => {
    if (!typingLoop) return;
    let sent = "";
    let at = 0;
    let out = false;
    const tick = () => {
      const now = JSON.stringify(typing.current);
      if (out || document.visibilityState !== "visible" || (now === sent && Date.now() - at < 5000)) return;
      out = true;
      sent = now;
      at = Date.now();
      const sentAt = Date.now();
      void typeBill(token, typing.current)
        .then((r) => {
          // THE CLOCK STARTS AT THE SCAN (MESITA-5290): the heartbeat answers
          // scan + 10 min; the ticket keeps that clock.
          if (r?.deadline_at) setClock((c) => clockOf(r.deadline_at, r.server_time, sentAt, c));
        })
        .finally(() => {
          out = false;
        });
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [typingLoop, token]);
  // Just joined on the guest check or the keys: the guest hears the keypad as
  // it stands (zeros on the guest check), so their Write Bill screen holds.
  useEffect(() => {
    if (listening && (view === "guest" || view === "type")) liveTyping(typing.current);
  }, [listening, view, liveTyping]);

  const go = useCallback((billId: string, staff: Staff) => {
    keepBillStaff(billId, staff);
    keepBillDraft(billId, null);
    router.replace(`/bill/${billId}`);
  }, [router]);

  // THE TICKET LIVES (MESITA-5236): read every half second while the guest
  // check and the keys are up, so a cancel or the clock shows within a second.
  // On the topic (MESITA-5812): every change now, and every 5 s.
  // A Send or a cancel in flight answers for itself.
  const quiet = useRef(false);
  useEffect(() => {
    quiet.current = busy === "send" || busy === "cancel" || busy === "no" || busy === "code";
  }, [busy]);
  const polled = view === "guest" || view === "type" ? found : null;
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
            if ("refused" in r) return go(polled.billId, polled.staff);
            const readAt = Date.now();
            setClock((c) => clockOf(r.bill.deadline_at ?? r.bill.expires_at, r.server_time, readAt, c));
            setTopic(r.bill.topic ?? null);
            if (r.bill.state !== "open") return go(polled.billId, polled.staff);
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
      timer = setTimeout(() => void loop(), listening ? LISTEN_READ_MS : 500);
    };
    const now = () => void loop();
    kick.current = now;
    timer = setTimeout(now, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
      if (kick.current === now) kick.current = null;
    };
  }, [polled, go, listening]);
  const say = (r: "failed" | { error: string }) => {
    setError(r === "failed" ? "Couldn't reach Mesita. Tap again." : r.error);
    setBusy(null);
  };

  // THE SCAN IS THE KEY (MESITA-5464): sign in by the QR, open the ticket,
  // read it. A refusal (an expired QR, a ticket over) says so; a lost
  // connection offers Try again.
  const begin = useCallback(async () => {
    const fail = (r: "failed" | { error: string }) => {
      setBusy(null);
      if (r === "failed") return setError("Couldn't reach Mesita. Try again.");
      setError(r.error);
      setView("refused");
    };
    const key = await signIn({ token });
    if (key === "failed" || "refused" in key) return fail(key);
    const staff: Staff = { place_id: key.place.id, staff_token: key.staff_token };
    const opened = await openBill(staff, { token });
    if (opened === "failed" || "refused" in opened) return fail(opened);
    const now = await getBill(staff, opened.bill_id);
    if (now === "failed" || "refused" in now) return fail(now);
    const readAt = Date.now();
    setClock(clockOf(now.bill.deadline_at ?? now.bill.expires_at, now.server_time, readAt, null));
    setTopic(now.bill.topic ?? null);
    setBusy(null);
    // A bill already sent, accepted or over: its own screen, never typed again.
    if (now.bill.state !== "open") return go(opened.bill_id, staff);
    const guestCheck = now.guest_check === true;
    const codeStep = now.bill.code_step ?? "off";
    setFound({ billId: opened.bill_id, staff, version: now.bill.version, currency: now.bill.currency, name: now.guest_name ?? null, photo: now.guest_photo, guestCheck, codeStep, waiter: now.bill.waiter_name ?? null });
    // A code already matched on this bill (a reload): it confirmed the guest.
    if (guestCheck && codeStep !== "done") {
      setView("guest");
    } else {
      setStart(readBillDraft(opened.bill_id));
      setView("type");
    }
  }, [token, go]);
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
    // ended (MESITA-5236, "ended") is never reopened silently: its screen
    // says why, with Send again.
    if (r !== "failed" && "refused" in r && r.code === "expired") {
      const old = await getBill(at.staff, at.billId);
      if (old !== "failed" && !("refused" in old) && old.bill.state === "expired") {
        const next = await openBill(at.staff, { again_bill_id: at.billId });
        const now = next === "failed" || "refused" in next ? next : await getBill(at.staff, next.bill_id);
        if (now === "failed" || "refused" in now) return say(now);
        at = { ...at, billId: now.bill.id, version: now.bill.version };
        if (now.bill.state !== "open") return go(at.billId, at.staff);
        setFound(at);
        r = await sendBill(at.staff, { bill_id: at.billId, version: at.version, ...bill_tip });
      }
    }
    if (r === "failed") return say(r);
    if ("refused" in r && r.code === "code_needed") {
      // Codes were switched on since the read (MESITA-5773): back to the guest screen's pad.
      setFound({ ...at, codeStep: r.code_step ?? "needed" });
      setBusy(null);
      setError(r.code_step === "no_codes" ? null : r.error);
      return setView("guest");
    }
    if ("refused" in r) {
      // Accepted, changed or over, or a new key is needed (the bill's screen
      // signs in again by its id): the bill's own screen says it.
      if (["accepted", "stale", "expired", "ended", "gone", SCAN_NEEDED].includes(r.code)) return go(at.billId, at.staff);
      return say(r);
    }
    go(at.billId, at.staff);
  }

  /** The pad's last digit (MESITA-5793): the code goes to service-bill-code
   *  once, and nowhere else. Right: the amount, with the waiter's name. */
  async function enterCode(code: string) {
    if (!found || busy) return;
    const w = guestWords();
    setBusy("code");
    setError(null);
    const r = await checkCode(found.staff, found.billId, code);
    setBusy(null);
    const clear = (shake: boolean, text: string | null) => {
      setPadShake(shake);
      setPadClear((n) => n + 1);
      setError(text);
    };
    if (r === "failed") return clear(false, w.failed);
    if ("refused" in r) {
      if (r.code === "wrong_code") return clear(true, w.wrong(r.tries_left ?? null));
      if (r.code === "wrong_code_limit") {
        setEndedWhy("locked");
        return setView("ended");
      }
      if (r.code === "no_codes") return setFound({ ...found, codeStep: "no_codes" });
      // The flag went off since the read: the one Yes.
      if (r.code === "not_available") return setFound({ ...found, codeStep: "off" });
      // Over, or a new key is needed: the bill's own screen says it.
      if (["ended", "accepted", "gone", "forbidden", SCAN_NEEDED].includes(r.code)) return go(found.billId, found.staff);
      return clear(false, r.error);
    }
    setFound({ ...found, codeStep: "done", waiter: r.waiter_name });
    setStart(readBillDraft(found.billId));
    setView("type");
  }

  /** "Not this guest" (MESITA-5793): ends the checkout with the reason
   *  not_same_person (MESITA-5777), so the guest's screen says why. */
  async function no() {
    if (!found || busy) return;
    setBusy("no");
    setError(null);
    const r = await closeBill(found.staff, found.billId, { reason: "not_same_person" });
    if (r === "failed") {
      setBusy(null);
      return setError(guestWords().failed);
    }
    // Not cancelled (already paid, or over): the bill's own screen says which.
    if ("refused" in r) return go(found.billId, found.staff);
    setBusy(null);
    setEndedWhy("not_guest");
    setView("ended");
  }

  /** The ✕'s reason (MESITA-5808): ends the ticket for both sides with
   *  why; the bill's screen says so and names the reason. No answer in 5 s:
   *  back to the keys, "Couldn't cancel", ✕ enabled. */
  async function cancelTicket(why: CancelWhy) {
    if (!found || busy) return;
    setBusy("cancel");
    setError(null);
    const r = await withinMs(closeBill(found.staff, found.billId, why), CANCEL_WAIT_MS);
    setBusy(null);
    setCancelling(false);
    if (r === "late" || r === "failed") return setError(CANCEL_FAILED);
    // Cancelled, or paid, confirming, ended: the bill's own screen says which.
    go(found.billId, found.staff);
  }

  // The QR expired or the ticket is over: the server's words.
  if (view === "refused") {
    return (
      <main className="proof pay-end" data-scan="refused">
        <h1>No bill here</h1>
        <p className="proof-line">{error ?? "Scan the guest's QR again."}</p>
      </main>
    );
  }
  if (view === "start") {
    return busy === "start" ? (
      <main className="proof" data-scan="start">
        <Bones label="Opening the bill" />
      </main>
    ) : (
      <main className="proof" data-scan="start">
        <p className="proof-status" role="alert">
          {error ?? "Couldn't reach Mesita. Try again."}
        </p>
        <button type="button" onClick={retry}>
          Try again
        </button>
      </main>
    );
  }
  if (view === "ended") {
    const w = guestWords();
    return (
      <main className="proof pay-end pay-red" data-scan="ended" data-ended={endedWhy}>
        <h1>{w.ended}</h1>
        <p className="proof-line">{endedWhy === "not_guest" ? w.endedNotGuest : endedWhy === "locked" ? w.endedLocked : w.endedPlain}</p>
        <p className="proof-line">{w.scanAgain}</p>
      </main>
    );
  }
  const timer = <TicketTimer clock={clock} />;
  const cancelX = <CancelX disabled={busy !== null} onOpen={() => setCancelling(true)} />;
  const confirm = <CancelPicker open={cancelling} waiting={busy === "cancel"} onKeep={keepTicket} onCancel={(why) => void cancelTicket(why)} />;
  // THE GUEST LEFT THE TOPIC (MESITA-5812): amber; it ends nothing.
  const away = live.guestAway ? <ReconnectingLine closesInS={null} readAtMs={0} /> : null;
  if (view === "guest" && found) {
    return (
      <>
      <GuestCheck
        name={found.name}
        photo={found.photo}
        codeStep={found.codeStep}
        checking={busy === "code"}
        closing={busy === "no"}
        error={error}
        clear={padClear}
        shake={padShake}
        onCode={(code) => void enterCode(code)}
        onYes={() => {
          setError(null);
          setStart(readBillDraft(found.billId));
          setView("type");
        }}
        onNo={() => void no()}
        timer={timer}
        cancel={cancelX}
        top={away}
      />
      {confirm}
      </>
    );
  }
  return (
    <>
      <BillEntry
        currency={found?.currency ?? null}
        start={start}
        onTyping={onType}
        busy={busy === "send"}
        error={error}
        onSend={(bill, tip) => void send(bill, tip)}
        top={away}
        timer={timer}
        cancel={cancelX}
        guest={found?.guestCheck === true}
        waiter={found?.waiter ?? null}
      />
      {confirm}
    </>
  );
}
