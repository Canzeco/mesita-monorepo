"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { visitCancelStaffLabel, WAITER_CANCEL_NOTE_MAX, WAITER_CANCEL_REASONS, type WaiterCancelReason } from "@mesita/place-profile/lib/ticket-catalog";
import type { CancelWhy } from "@/lib/bill-api";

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

/** THE PICKER'S WORDS (MESITA-5808), English or Spanish by the waiter's
 *  browser language, as GUEST_WORDS in BillEntry.tsx. The reasons' own
 *  labels are the catalog's (visitCancelStaffLabel). */
export const CANCEL_WORDS = {
  en: {
    title: "Why are you cancelling?",
    sub: "The checkout ends for you and the guest.",
    keep: "Keep going",
    note: "Add a note (optional)",
    cancel: "Cancel checkout",
    cancelling: "Cancelling…",
    reason: "Reason",
  },
  es: {
    title: "¿Por qué cancelas?",
    sub: "El checkout termina para ti y para el cliente.",
    keep: "Seguir",
    note: "Agrega una nota (opcional)",
    cancel: "Cancelar checkout",
    cancelling: "Cancelando…",
    reason: "Motivo",
  },
} as const;
export type CancelWords = (typeof CANCEL_WORDS)["en" | "es"];
export function cancelWords(language?: string): CancelWords {
  const lang = language ?? (typeof navigator === "undefined" ? undefined : navigator.language);
  return lang?.toLowerCase().startsWith("es") ? CANCEL_WORDS.es : CANCEL_WORDS.en;
}
/** A reason's label in the waiter's browser language. */
export function reasonLabel(reason: string | null | undefined, language?: string): string | null {
  return visitCancelStaffLabel(reason, language ?? (typeof navigator === "undefined" ? undefined : navigator.language));
}

/** THE ✕ ASKS WHY (MESITA-5808), over the whole page, the same on
 *  /pay/<token> and /bill/<id>: the catalog's six waiter reasons as six large
 *  buttons, one tap each, which cancels at once. "Other" opens one short note
 *  (optional) and Cancel checkout. "Keep going" cancels nothing. */
export function CancelPicker({ open, ...card }: { open: boolean; waiting: boolean; onKeep: () => void; onCancel: (why: CancelWhy) => void }) {
  // Mounted only while open: the next ✕ starts clean.
  return open ? <PickerCard {...card} /> : null;
}

function PickerCard({ waiting, onKeep, onCancel }: { waiting: boolean; onKeep: () => void; onCancel: (why: CancelWhy) => void }) {
  const keep = useRef<HTMLButtonElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const [other, setOther] = useState(false);
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<WaiterCancelReason | null>(null);
  const w = cancelWords();
  useEffect(() => {
    keep.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !waiting) onKeep();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [waiting, onKeep]);
  useEffect(() => {
    if (other) noteRef.current?.focus();
  }, [other]);
  const pick = (reason: WaiterCancelReason) => {
    if (waiting) return;
    if (reason === "other" && !other) return setOther(true);
    setPicked(reason);
    onCancel(reason === "other" ? { reason, note } : { reason });
  };
  return createPortal(
    <div className="why-modal" role="dialog" aria-modal="true" aria-label={w.title} data-cancel-picker>
      <button type="button" className="why-back" aria-label={w.keep} disabled={waiting} onClick={onKeep} />
      <div className="why-card tc-card pay-reject-confirm">
        <p className="proof-line pay-reject-title">{w.title}</p>
        <p className="pay-final-line">{w.sub}</p>
        {other ? (
          <form
            className="cx-other"
            onSubmit={(e) => {
              e.preventDefault();
              pick("other");
            }}
          >
            <p className="cx-picked">{reasonLabel("other")}</p>
            <input
              ref={noteRef}
              type="text"
              className="cx-note"
              aria-label={w.note}
              placeholder={w.note}
              maxLength={WAITER_CANCEL_NOTE_MAX}
              value={note}
              disabled={waiting}
              onChange={(e) => setNote(e.target.value)}
            />
            <button type="submit" className="verify-reject" disabled={waiting}>
              {waiting ? w.cancelling : w.cancel}
            </button>
          </form>
        ) : (
          <div className="cx-reasons">
            {WAITER_CANCEL_REASONS.map((r) => (
              <button key={r} type="button" className="cx-reason" data-reason={r} disabled={waiting} onClick={() => pick(r)}>
                {waiting && picked === r ? w.cancelling : reasonLabel(r)}
              </button>
            ))}
          </div>
        )}
        <button ref={keep} type="button" className="quiet cx-keep" disabled={waiting} onClick={onKeep}>
          {w.keep}
        </button>
      </div>
    </div>,
    document.body,
  );
}
