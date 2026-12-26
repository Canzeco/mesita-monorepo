import { useCallback, useEffect, useRef, useState } from "react";
import { type BillAnswer, answerBill, leavePay, readPayAgain } from "@/lib/api";
import { type Answered, type Bill, IDLE_FOR_MS, IDLE_READ_MS, isLive, LIVE_READ_MS, needsCode, type PayCode } from "@/lib/bill";

// The QR and the bill, read while the page is on screen: every five seconds
// with a bill open (each read also tells the waiter's side the guest is here),
// every three while the QR waits, none after ten minutes unscanned or once
// paid. One call at a time, so an older read never lands over a newer one.

type State = { code: PayCode | null; bill: Bill | null; limited: boolean; skew: number; off: boolean; fails: number; read: boolean };
const EMPTY: State = { code: null, bill: null, limited: false, skew: 0, off: false, fails: 0, read: false };

export function usePay(placeId: string) {
  const [state, setState] = useState(EMPTY);
  const now = useRef(EMPTY);
  const mintedAt = useRef(0);
  const following = useRef<string | null>(null);
  const atTable = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [stale, setStale] = useState(false);
  const [round, setRound] = useState(0);

  /** One after the other, whatever asked. */
  const inTurn = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(run);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);

  const readNow = useCallback(async () => {
    const s = now.current;
    const at = Date.now();
    const mint = !s.off && s.bill === null && needsCode({ live: false, code: s.code, skewMs: s.skew, nowMs: at, mintedAt: mintedAt.current });
    if (mint) mintedAt.current = at;
    const r = await readPayAgain(placeId, { mint, bill: following.current });
    let next: State;
    if (r === null) next = { ...s, fails: s.fails + 1 };
    else {
      const server = Date.parse(r.server_time);
      const mid = (at + Date.now()) / 2;
      if (isLive(r.bill)) following.current = r.bill.id;
      next = { code: r.code ?? s.code, bill: r.bill, limited: r.limited, skew: Number.isFinite(server) ? server - mid : s.skew, off: r.off || s.off, fails: 0, read: true };
    }
    now.current = next;
    setState(next);
    return r !== null;
  }, [placeId]);

  const read = useCallback(() => inTurn(readNow), [inTurn, readNow]);

  const answer = useCallback(
    (bill: string, a: BillAnswer): Promise<Answered> =>
      inTurn(async () => {
        const r = await answerBill(placeId, bill, a);
        await readNow();
        return r;
      }),
    [inTurn, readNow, placeId],
  );

  /** A fresh QR: the bill on screen is left behind. */
  const startOver = useCallback(
    () =>
      inTurn(async () => {
        following.current = null;
        mintedAt.current = 0;
        now.current = { ...now.current, bill: null, code: null, off: false };
        await readNow();
        setStale(false);
        setRound((n) => n + 1);
      }),
    [inTurn, readNow],
  );

  /** The guest is paying the waiter: a phone put away now ends nothing. */
  const payingAtTable = useCallback(
    (on: boolean) => {
      atTable.current = on;
      if (on && following.current) leavePay(placeId, following.current, true);
    },
    [placeId],
  );

  const live = isLive(state.bill);
  const done = state.bill?.state === "paid" || (state.off && !live);
  useEffect(() => {
    if (done) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const plan = (wait: number) => {
      timer = setTimeout(async () => {
        if (document.visibilityState !== "visible") return;
        await read();
        if (!alive) return;
        if (!live && Date.now() - started >= IDLE_FOR_MS) return setStale(true);
        plan(live ? LIVE_READ_MS : IDLE_READ_MS);
      }, wait);
    };
    plan(now.current.read ? (live ? LIVE_READ_MS : IDLE_READ_MS) : 0);
    const onShow = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") plan(0);
      else if (live && following.current) leavePay(placeId, following.current, atTable.current);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [done, live, read, placeId, round]);

  // The waiter scans this screen: it stays lit where the browser allows it.
  useEffect(() => {
    if (done || stale || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then((l) => {
        if (over) void l.release();
        else lock = l;
      }, () => undefined);
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [done, stale]);

  return { ...state, stale, read, answer, startOver, payingAtTable };
}
