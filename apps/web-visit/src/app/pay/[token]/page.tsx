"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BillEntry, GuestCheck } from "@/components/BillEntry";
import { Bones } from "@/components/Bones";
import { CANCEL_FAILED, CANCEL_WAIT_MS, CancelConfirm, CancelX, type Clock, clockOf, TicketTimer, withinMs } from "@/components/TicketClock";
import { closeBill, getBill, keepBillDraft, keepBillStaff, openBill, readBillDraft, SCAN_NEEDED, sendBill, signIn, type Staff, typeBill, type Typing } from "@/lib/bill-api";

// /pay/<token> — the waiter scanned a guest's Mesita QR: the scan is the key
// (MESITA-5464, no waiter code): the page signs in by the QR on load, then
// Bill, Tip and Send bill. Nothing about the phone is kept. The ticket's
// 10-minute clock starts at the scan (MESITA-5236): from the first read the
// page counts it and polls the ticket, and any ending opens the bill's own
// screen, which says why and offers Send again. "Is this your guest?" comes
// only where the place asks for it (MESITA-5271, Off by default): otherwise the
// scan goes straight to the bill.

type Found = { billId: string; staff: Staff; version: number; currency: string; name: string | null; photo: string | null; age: number | null; sex: "female" | "male" | null; guestCheck: boolean };

export default function ScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [start, setStart] = useState<{ bill: number; tip: number } | undefined>();
  const [view, setView] = useState<"start" | "refused" | "guest" | "type" | "ended">("start");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState<"start" | "send" | "no" | "cancel" | null>("start");
  const [error, setError] = useState<string | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const keepTicket = useCallback(() => setCancelling(false), []);

  // THE GUEST WATCHES IT BEING TYPED (MESITA-4887): every 250 ms when it
  // changed, every five while it did not, one call at a time.
  const typing = useRef<Typing>({ bill_cents: 0, tip_cents: 0, step: "bill" });
  const onTyping = useCallback((bill_cents: number, tip_cents: number, step: "bill" | "tip") => {
    typing.current = { bill_cents, tip_cents, step };
  }, []);
  const billId = found?.billId ?? null;
  const onType = useCallback((bill: number, tip: number, step: "bill" | "tip") => {
    onTyping(bill, tip, step);
    if (billId && bill > 0) keepBillDraft(billId, { bill, tip });
  }, [billId, onTyping]);
  useEffect(() => {
    if (view === "start" || view === "guest") typing.current = { bill_cents: 0, tip_cents: 0, step: "bill" };
  }, [view]);
  const live = view === "start" || view === "guest" || view === "type";
  useEffect(() => {
    if (!live) return;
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
  }, [live, token]);

  const go = useCallback((billId: string, staff: Staff) => {
    keepBillStaff(billId, staff);
    keepBillDraft(billId, null);
    router.replace(`/bill/${billId}`);
  }, [router]);

  // THE TICKET LIVES (MESITA-5236): read every half second while the guest
  // check and the keys are up, so a cancel or the clock shows within a second.
  // A Send or a cancel in flight answers for itself.
  const quiet = useRef(false);
  useEffect(() => {
    quiet.current = busy === "send" || busy === "cancel" || busy === "no";
  }, [busy]);
  const polled = view === "guest" || view === "type" ? found : null;
  useEffect(() => {
    if (!polled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (document.visibilityState === "visible" && !quiet.current) {
        const r = await getBill(polled.staff, polled.billId);
        if (!alive) return;
        if (r !== "failed" && !quiet.current) {
          if ("refused" in r) return go(polled.billId, polled.staff);
          const readAt = Date.now();
          setClock((c) => clockOf(r.bill.deadline_at ?? r.bill.expires_at, r.server_time, readAt, c));
          if (r.bill.state !== "open") return go(polled.billId, polled.staff);
        }
      }
      if (alive) timer = setTimeout(() => void loop(), 500);
    };
    timer = setTimeout(() => void loop(), 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [polled, go]);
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
    setBusy(null);
    // A bill already sent, accepted or over: its own screen, never typed again.
    if (now.bill.state !== "open") return go(opened.bill_id, staff);
    const guestCheck = now.guest_check === true;
    setFound({ billId: opened.bill_id, staff, version: now.bill.version, currency: now.bill.currency, name: now.guest_name ?? null, photo: now.guest_photo, age: now.guest_age ?? null, sex: now.guest_sex ?? null, guestCheck });
    if (guestCheck) {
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
    if ("refused" in r) {
      // Accepted, changed or over, or a new key is needed (the bill's screen
      // signs in again by its id): the bill's own screen says it.
      if (["accepted", "stale", "expired", "ended", "gone", SCAN_NEEDED].includes(r.code)) return go(at.billId, at.staff);
      return say(r);
    }
    go(at.billId, at.staff);
  }

  async function no() {
    if (!found || busy) return;
    setBusy("no");
    setError(null);
    const r = await closeBill(found.staff, found.billId, "cancel");
    if (r === "failed") return say(r);
    // Not cancelled (already paid, or over): the bill's own screen says which.
    if ("refused" in r) return go(found.billId, found.staff);
    setBusy(null);
    setView("ended");
  }

  /** The ✕: ends the ticket for both sides; the bill's screen says so.
   *  No answer in 5 s: back to the keys, "Couldn't cancel", ✕ enabled. */
  async function cancelTicket() {
    if (!found || busy) return;
    setBusy("cancel");
    setError(null);
    const r = await withinMs(closeBill(found.staff, found.billId, "cancel"), CANCEL_WAIT_MS);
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
    return (
      <main className="proof pay-end" data-scan="ended">
        <h1>Nothing was sent</h1>
        <p className="proof-line">Scan your guest&apos;s QR.</p>
      </main>
    );
  }
  const timer = <TicketTimer clock={clock} />;
  const cancelX = <CancelX disabled={busy !== null} onOpen={() => setCancelling(true)} />;
  const confirm = <CancelConfirm open={cancelling} waiting={busy === "cancel"} onKeep={keepTicket} onCancel={() => void cancelTicket()} />;
  if (view === "guest" && found) {
    return (
      <>
      <GuestCheck
        name={found.name}
        photo={found.photo}
        age={found.age}
        sex={found.sex}
        busy={busy === "no"}
        error={error}
        onYes={() => {
          setError(null);
          setStart(readBillDraft(found.billId));
          setView("type");
        }}
        onNo={() => void no()}
        timer={timer}
        cancel={cancelX}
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
        timer={timer}
        cancel={cancelX}
        guest={found?.guestCheck === true}
      />
      {confirm}
    </>
  );
}
