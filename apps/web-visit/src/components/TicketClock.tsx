"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// THE TICKET'S CLOCK AND ITS ✕ (MESITA-5236). One clock per ticket: it starts
// at the scan (MESITA-5464) and never moves (deadline_at). The phone counts it on
// the server's time, never its own: the skew is the server's clock minus this
// phone's, read with every answer.

export type Clock = { deadlineMs: number; skewMs: number };

/** The clock from one server read, or null when the read carried none (no
 *  timer before the first server read). Keeps the last skew unless the new
 *  one is a second or more off, so the count does not jitter with latency. */
export function clockOf(deadlineAt: string | null | undefined, serverTime: string | null | undefined, readAtMs: number, last: Clock | null): Clock | null {
  const deadlineMs = deadlineAt ? Date.parse(deadlineAt) : NaN;
  const serverMs = serverTime ? Date.parse(serverTime) : NaN;
  if (!Number.isFinite(deadlineMs) || !Number.isFinite(serverMs)) return last;
  const fresh = serverMs - readAtMs;
  const skewMs = last && Math.abs(last.skewMs - fresh) < 1000 ? last.skewMs : fresh;
  return last && last.deadlineMs === deadlineMs && last.skewMs === skewMs ? last : { deadlineMs, skewMs };
}

/** No answer by then: the call is treated as lost (it may still land). */
export function withinMs<T>(p: Promise<T>, ms: number): Promise<T | "late"> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve("late"), ms);
    void p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve("late");
      },
    );
  });
}

export const CANCEL_WAIT_MS = 5000;
export const CANCEL_FAILED = "Couldn't cancel. Try again.";

/** "9:41 left"; amber under a minute; at 0 "Ending…" until the server answers,
 *  and "check your connection" when it has not in 5 s. */
export function TicketTimer({ clock }: { clock: Clock | null }) {
  const [now, setNow] = useState(0);
  const deadlineMs = clock?.deadlineMs ?? null;
  const skewMs = clock?.skewMs ?? 0;
  useEffect(() => {
    if (deadlineMs === null) return;
    const tick = () => setNow(Date.now() + skewMs);
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 250);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [deadlineMs, skewMs]);
  if (deadlineMs === null || now === 0) return null;
  const left = deadlineMs - now;
  const secs = Math.ceil(left / 1000);
  const clockText = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} left`;
  // THE LAST MINUTE SAYS SO (Pato, MESITA-5290): amber, bold, and why.
  const text = left > 0 ? (left < 60_000 ? `${clockText} · finish before it ends` : clockText) : left > -CANCEL_WAIT_MS ? "Ending…" : "Ending… check your connection";
  return (
    <span className={`wp-timer${left < 60_000 ? " hs-warn" : ""}`} role="timer" aria-live="off">
      {text}
    </span>
  );
}

/** The ✕: a 44 px target in the step bar. */
export function CancelX({ disabled, onOpen }: { disabled?: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="wp-back wp-x" aria-label="Cancel ticket" aria-haspopup="dialog" disabled={disabled} onClick={onOpen}>
      ✕
    </button>
  );
}

/** "Cancel this ticket?" over the whole page. */
export function CancelConfirm({ open, waiting, onKeep, onCancel }: { open: boolean; waiting: boolean; onKeep: () => void; onCancel: () => void }) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    keep.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !waiting) onKeep();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, waiting, onKeep]);
  if (!open) return null;
  return createPortal(
    <div className="why-modal" role="dialog" aria-modal="true" aria-label="Cancel this ticket?">
      <button type="button" className="why-back" aria-label="Keep ticket" disabled={waiting} onClick={onKeep} />
      <div className="why-card tc-card pay-reject-confirm">
        <p className="proof-line pay-reject-title">Cancel this ticket?</p>
        <p className="pay-final-line">It ends for you and the guest.</p>
        <div className="yes-no">
          <button ref={keep} type="button" className="quiet" disabled={waiting} onClick={onKeep}>
            Keep ticket
          </button>
          <button type="button" className="verify-reject" disabled={waiting} onClick={onCancel}>
            {waiting ? "Cancelling…" : "Cancel ticket"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
