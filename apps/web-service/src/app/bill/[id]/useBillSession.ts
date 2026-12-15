import { useCallback, useEffect, useRef, useState } from "react";
import { awayBill, type CancelWhy, closeBill, getBill, isRefused, keepBillDraft, keepBillStaff, readBillStaff, SCAN_NEEDED, signIn as signInBy, type BillRead, type BillState, type Refused, type Staff } from "@/lib/bill-api";
import { CANCEL_WAIT_MS, type Clock, clockOf, useEscape, useModalFocus, withinMs } from "@/components/TicketClock";
import { useT } from "@/i18n/I18nProvider";
import { refusalText } from "@/i18n/words";
import { LISTEN_READ_MS, useBillLive } from "@/lib/bill-live";

// The waiter's bill page's state and calls (BillScreen.tsx draws it): the
// read, the silent sign-in, the 5 s read loop, the bill's topic, and the
// taps' one-call-at-a-time `run` and the ✕'s `cancelTicket`.

const DONE: BillState[] = ["paid", "cancelled", "expired"];
export function useBillSession(billId: string) {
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
  // The itemized bill stays behind Why until the waiter asks; Why is a modal
  // over the whole page.
  const [why, setWhy] = useState(false);
  const whyClose = useRef<HTMLButtonElement>(null);
  useModalFocus(why);
  useEffect(() => {
    if (why) whyClose.current?.focus();
  }, [why]);
  const closeWhy = useCallback(() => setWhy(false), []);
  useEscape(closeWhy, why);
  const stamp = useRef("");

  // Another phone, a closed tab or a 403 scan_needed: a new key by the bill's
  // id, silently. Refused with "gone": the bill is gone.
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
        // Only the server's "gone" ends the page; any other refusal is a miss.
        if (r.code === "gone") setGone(true);
        else setMisses((x) => x + 1);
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
    const at = Date.now();
    if ("refused" in r) {
      if (r.code === SCAN_NEEDED) {
        await signIn();
        return;
      }
      // Only "gone" ends the page; another refusal is a miss and the read goes on.
      if (r.code === "gone") return setGone(true);
      return setMisses((x) => x + 1);
    }
    setMisses(0);
    const next = `${r.bill.state}:${r.bill.version}:${r.bill.waiter_ready === true}`;
    if (next !== stamp.current) {
      stamp.current = next;
      setArmedAt(Date.now() + 1000);
      setTimeout(() => setNow(Date.now()), 1050);
    }
    setClock((c) => clockOf(r.bill.deadline_at ?? r.bill.expires_at, r.server_time, at, c));
    setReadAt(at);
    setRead(r);
  }, [billId, signIn, staff]);

  const state = read?.bill.state ?? null;
  const stopped = gone || (state !== null && DONE.includes(state));
  // ON THE BILL'S TOPIC: every change re-reads now.
  const onChange = useCallback(() => {
    if (document.visibilityState === "visible") void refresh();
  }, [refresh]);
  const live = useBillLive(stopped ? null : read?.bill.topic, onChange);
  // THE GUEST WATCHES IT BEING TYPED: each change as a `typing` event on the
  // topic, and the digits kept as a draft.
  const liveTyping = live.typing;
  const onTyping = useCallback((bill_cents: number, tip_cents: number, step: "bill" | "tip") => {
    liveTyping({ bill_cents, tip_cents, step });
    if (bill_cents > 0) keepBillDraft(billId, { bill: bill_cents, tip: tip_cents });
  }, [billId, liveTyping]);
  useEffect(() => {
    if (stopped) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (document.visibilityState === "visible") await refresh();
      if (alive) timer = setTimeout(() => void loop(), LISTEN_READ_MS);
    };
    void loop();
    // A LOCKED PHONE DOES NOT END A CHECKOUT: the loop reads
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
  async function run(name: string, call: (s: Staff) => Promise<object | Refused | "failed">): Promise<boolean> {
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
      if (isRefused(r) && r.code === SCAN_NEEDED) {
        const again = await signIn();
        if (!again) {
          setError(t("common.unreachableTap"));
          return false;
        }
        r = await call(again);
      }
      if (r === "failed") {
        setError(t("common.unreachableTap"));
        return false;
      }
      if (isRefused(r)) {
        setError(refusalText(r, t));
        await refresh();
        return false;
      }
      await refresh();
      return true;
    } finally {
      setBusy(null);
    }
  }

  /** The ✕'s reason: "Cancelling…" on it; no answer in 5 s,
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

  return {
    read, gone, misses, editing, setEditing, busy, error, setError, cancelling, setCancelling,
    clock, readAt, finished, setFinished, armedAt, now, why, setWhy, whyClose, live, onTyping,
    run, cancelTicket, keepTicket,
  };
}
