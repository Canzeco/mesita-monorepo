import { useCallback, useEffect, useRef, useState } from "react";
import { readCardAgain } from "@/lib/api";
import { type CardAnswer, type CardNews, cardNews, FAILS_TO_SAY, nextReadMs, READ_FOR_MS } from "@/lib/card";

// The open card, and the reads that let the guest see their visit land: every
// five seconds while the page is on screen with a QR to scan, slower after two
// minutes, none after ten (nextReadMs). Each read waits for the last answer.

export function useCard(placeId: string, first: CardAnswer) {
  const [answer, setAnswer] = useState(first);
  const [news, setNews] = useState<CardNews | null>(null);
  const [fails, setFails] = useState(0);
  const [stale, setStale] = useState(false);
  const now = useRef(first);
  const failed = useRef(0);
  const last = useRef<CardNews | null>(null);
  const reading = useRef<Promise<boolean> | null>(null);

  const show = useCallback((next: CardAnswer) => {
    const a = now.current.read;
    const b = next.read;
    if (a.kind === "card" && b.kind === "card") {
      const n = cardNews(a.card, b.card);
      if (n) {
        last.current = n;
        setNews(n);
      }
    }
    now.current = next;
    setAnswer(next);
  }, []);

  /** One read at a time. False when nothing came back; the last card stays. */
  const read = useCallback((): Promise<boolean> => {
    reading.current ??= (async () => {
      const next = await readCardAgain(placeId);
      reading.current = null;
      failed.current = next ? 0 : failed.current + 1;
      setFails(failed.current);
      if (next) show(next);
      return next !== null;
    })();
    return reading.current;
  }, [placeId, show]);

  /** The card after a change made here: a read already on its way may be older. */
  const readNew = useCallback(async () => {
    await reading.current;
    return read();
  }, [read]);

  const card = answer.read.kind === "card" ? answer.read.card : null;
  const scannable = Boolean(card?.member?.url);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!scannable) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = Date.now();
    const plan = () => {
      const wait = nextReadMs({ elapsed: Date.now() - started, fails: failed.current, last: last.current });
      if (wait === null) {
        if (Date.now() - started >= READ_FOR_MS) setStale(true);
        return;
      }
      // Up to a second at random, so a full room does not ask at once.
      timer = setTimeout(async () => {
        if (document.visibilityState !== "visible") return;
        await read();
        if (alive) plan();
      }, wait + Math.random() * 1000);
    };
    plan();
    const onShow = async () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      // A phone taken out again at the counter gets its ten minutes anew.
      if (Date.now() - started >= READ_FOR_MS) {
        started = Date.now();
        last.current = null;
      }
      const ok = await read();
      if (!alive) return;
      if (ok) setStale(false);
      clearTimeout(timer);
      plan();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [scannable, read, round]);

  /** Refresh: one read, and the reads begin again. */
  const refresh = useCallback(async () => {
    const ok = await read();
    if (ok) {
      last.current = null;
      setStale(false);
      setRound((n) => n + 1);
    }
    return ok;
  }, [read]);

  return { answer, card, news, stale, lost: fails >= FAILS_TO_SAY, readNew, refresh };
}
