"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BillEntry, CodeEntry, GuestCheck } from "@/components/BillEntry";
import { CANCEL_FAILED, CANCEL_WAIT_MS, CancelConfirm, CancelX, type Clock, clockOf, TicketTimer, withinMs } from "@/components/TicketClock";
import { closeBill, getBill, keepBillDraft, keepBillStaff, openBill, readBillDraft, sendBill, signIn, type Staff, typeBill, type Typing } from "@/lib/bill-api";

// /pay/<token> — the waiter scanned a guest's Mesita QR: the Code first
// (MESITA-4916): the place's 6 digits (MESITA-4904), the name where asked, then whose QR it is; then
// Bill, Tip and Send bill. Nothing about the phone is kept. The ticket's
// 10-minute clock starts at the code (MESITA-5236): from the first read the
// page counts it and polls the ticket, and any ending opens the bill's own
// screen, which says why and offers Send again. "Is this your guest?" comes
// only where the place asks for it (MESITA-5271, Off by default): otherwise the
// code goes straight to the bill.

type Found = { billId: string; staff: Staff; version: number; name: string | null; photo: string | null; age: number | null; sex: "female" | "male" | null; guestCheck: boolean };

export default function ScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [start, setStart] = useState<{ bill: number; tip: number } | undefined>();
  const [view, setView] = useState<"code" | "guest" | "type" | "ended" | "closed">("code");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState<"code" | "send" | "no" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const keepTicket = useCallback(() => setCancelling(false), []);

  // THE GUEST WATCHES IT BEING TYPED (MESITA-4887): every 250 ms when it
  // changed, every five while it did not, one call at a time.
  const typing = useRef<Typing>({ bill_cents: 0, tip_cents: 0, step: "code" });
  const onTyping = useCallback((bill_cents: number, tip_cents: number, step: "bill" | "tip") => {
    typing.current = { bill_cents, tip_cents, step };
  }, []);
  const billId = found?.billId ?? null;
  const onType = useCallback((bill: number, tip: number, step: "bill" | "tip") => {
    onTyping(bill, tip, step);
    if (billId && bill > 0) keepBillDraft(billId, { bill, tip });
  }, [billId, onTyping]);
  useEffect(() => {
    if (view === "code") typing.current = { bill_cents: 0, tip_cents: 0, step: "code" };
    if (view === "guest") typing.current = { bill_cents: 0, tip_cents: 0, step: "bill" };
  }, [view]);
  const live = view === "code" || view === "guest" || view === "type";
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
          // scan + 10 min; the ticket opened by the code keeps that clock.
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

  async function enter(code: string): Promise<boolean> {
    if (busy) return false;
    setBusy("code");
    setError(null);
    const fail = (r: "failed" | { error: string }) => {
      if (r !== "failed" && "code" in r && r.code === "ticket_closed") {
        setBusy(null);
        setView("closed");
        return true;
      }
      say(r);
      // Only a refused code is typed again.
      return r === "failed" || !("code" in r) || r.code !== "staff_only";
    };
    const key = await signIn(code, { token });
    if (key === "failed" || "refused" in key) return fail(key);
    const staff: Staff = { place_id: key.place.id, staff_token: key.staff_token, waiter: key.waiter?.name ?? null };
    const opened = await openBill(staff, { token });
    if (opened === "failed" || "refused" in opened) return fail(opened);
    const now = await getBill(staff, opened.bill_id);
    if (now === "failed" || "refused" in now) return fail(now);
    const readAt = Date.now();
    setClock(clockOf(now.bill.deadline_at ?? now.bill.expires_at, now.server_time, readAt, null));
    setBusy(null);
    // A bill already sent, accepted or over: its own screen, never typed again.
    if (now.bill.state !== "open") {
      go(opened.bill_id, staff);
      return true;
    }
    const guestCheck = now.guest_check === true;
    setFound({ billId: opened.bill_id, staff, version: now.bill.version, name: now.guest_name ?? null, photo: now.guest_photo, age: now.guest_age ?? null, sex: now.guest_sex ?? null, guestCheck });
    if (guestCheck) {
      setView("guest");
    } else {
      setStart(readBillDraft(opened.bill_id));
      setView("type");
    }
    return true;
  }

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
      // Accepted, changed or over, or the code is needed again: the bill's own
      // screen says it.
      if (["accepted", "stale", "expired", "ended", "gone", "staff_code_needed"].includes(r.code)) return go(at.billId, at.staff);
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

  // THREE WRONG CODES (Pato, MESITA-4898: "terminate the ticket due to many
  // failed attempts").
  if (view === "closed") {
    return (
      <main className="proof pay-end" data-scan="closed">
        <h1>Ticket closed</h1>
        <p className="proof-line">Too many wrong codes. Ask the guest for a new QR and scan it.</p>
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
  if (view === "code") {
    return (
      <CodeEntry
        label="Next"
        busy={busy === "code"}
        error={error}
        onCode={enter}
        timer={clock ? timer : undefined}
      />
    );
  }
  return (
    <>
      <BillEntry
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
