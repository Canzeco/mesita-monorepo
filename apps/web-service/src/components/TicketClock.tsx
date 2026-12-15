"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WAITER_CANCEL_REASONS, type WaiterCancelReason } from "@mesita/place-profile/lib/ticket-catalog";
import { type CancelWhy, clipNote } from "@/lib/bill-api";
import { useT } from "@/i18n/I18nProvider";
import { mmss, reasonLabel } from "@/i18n/words";

// THE TICKET'S CLOCK AND ITS ✕. One clock per ticket: it starts at the scan
// and never moves (deadline_at). The phone counts it on the server's time,
// never its own: the skew is the server's clock minus this phone's, read with
// every answer. Also the modal helpers the ✕'s picker and Why share.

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

/** How long a cancel waits for its answer before the ✕ is offered again. */
export const CANCEL_WAIT_MS = 5000;

/** Date.now(), redrawn every `everyMs` while `on`; 0 before the first tick. */
function useNow(everyMs: number, on: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!on) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, everyMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [everyMs, on]);
  return now;
}

/** "9:41 left"; amber under a minute; at 0 "Ending…" until the server answers,
 *  and "check your connection" when it has not in 5 s. */
export function TicketTimer({ clock }: { clock: Clock | null }) {
  const t = useT();
  const deadlineMs = clock?.deadlineMs ?? null;
  const now = useNow(250, deadlineMs !== null);
  if (deadlineMs === null || now === 0) return null;
  // The server's time now: this phone's plus the skew.
  const left = deadlineMs - (now + (clock?.skewMs ?? 0));
  const secs = Math.ceil(left / 1000);
  // THE LAST MINUTE SAYS SO: amber, bold, and why.
  const text =
    left > 0 ? t(left < 60_000 ? "clock.lastMinute" : "clock.left", { time: mmss(secs) }) : left > -CANCEL_WAIT_MS ? t("clock.ending") : t("clock.endingCheck");
  return (
    <span className={`wp-timer${left < 60_000 ? " hs-warn" : ""}`} role="timer" aria-live="off">
      {text}
    </span>
  );
}

/** "Reconnecting… · closes in about 0:42" in the catalog's amber: the guest left the bill's topic, the server says the
 *  guest's phone is quiet, or this page's reads fail. The countdown is the
 *  server's (`other_quiet.closes_in_s`), counted down from the read; none
 *  when the server gives none. It never ends anything. */
export function ReconnectingLine({ closesInS, readAtMs }: { closesInS: number | null; readAtMs: number }) {
  const now = useNow(500, closesInS !== null);
  const t = useT();
  const left = closesInS === null || now === 0 ? null : Math.max(closesInS - Math.floor(Math.max(now - readAtMs, 0) / 1000), 0);
  return (
    <p className="proof-status live-away" role="status" data-reconnecting>
      {t("common.reconnecting")}
      {left !== null ? ` · ${t("live.closesIn", { time: mmss(left) })}` : ""}
    </p>
  );
}

/** A MODAL KEEPS FOCUS INSIDE AND GIVES IT BACK. While `active`
 *  every other child of <body> is `inert` (no Tab, no click, hidden from
 *  assistive tech) and the dialog portalled into <body> stays live; on close
 *  the inert marks come off and focus returns to the element that opened it.
 *  Call it before any effect that moves focus into the dialog. */
export function useModalFocus(active = true) {
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const marked: Element[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el.matches(".why-modal") || el.hasAttribute("inert")) continue;
      el.setAttribute("inert", "");
      marked.push(el);
    }
    return () => {
      for (const el of marked) el.removeAttribute("inert");
      if (opener?.isConnected) opener.focus();
    };
  }, [active]);
}

/** Escape calls `onEscape` while `active`: a modal's way out. */
export function useEscape(onEscape: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onEscape, active]);
}

/** The ✕: a 44 px target in the step bar. */
export function CancelX({ disabled, onOpen }: { disabled?: boolean; onOpen: () => void }) {
  const t = useT();
  return (
    <button type="button" className="wp-back" aria-label={t("cancel.label")} aria-haspopup="dialog" disabled={disabled} onClick={onOpen}>
      ✕
    </button>
  );
}

/** THE ✕ ASKS WHY, over the whole page, the same on
 *  /pay/<token> and /bill/<id>: the catalog's six waiter reasons as six large
 *  buttons, one tap each, which cancels at once. "Other" opens one short note
 *  (optional, at most WAITER_CANCEL_NOTE_MAX characters as the server counts
 *  them) and Cancel checkout. "Keep going", the backdrop and Escape cancel
 *  nothing, and ask first when a note is typed. The question, its line and
 *  the reasons read in the waiter's language; Keep going and Cancel checkout
 *  are buttons, English in every language. */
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
  // ONE CANCEL PER CHECKOUT: the first pick sends; a second tap
  // before `waiting` reaches this card sends nothing. The card mounts fresh
  // on the next ✕, so a cancel that failed can be picked again.
  const sent = useRef(false);
  const t = useT();
  const title = t("cancel.title");
  useModalFocus();
  useEffect(() => {
    keep.current?.focus();
  }, []);
  // A typed note is never dropped without asking.
  const latest = useRef({ note, waiting, onKeep, t });
  useEffect(() => {
    latest.current = { note, waiting, onKeep, t };
  });
  const leave = useCallback(() => {
    const { note, waiting, onKeep, t } = latest.current;
    if (waiting || sent.current) return;
    if (note.trim() && !window.confirm(t("cancel.dropNote"))) return;
    onKeep();
  }, []);
  useEscape(leave);
  useEffect(() => {
    if (other) noteRef.current?.focus();
  }, [other]);
  const pick = (reason: WaiterCancelReason) => {
    if (waiting || sent.current) return;
    if (reason === "other" && !other) return setOther(true);
    sent.current = true;
    setPicked(reason);
    onCancel(reason === "other" ? { reason, note } : { reason });
  };
  return createPortal(
    <div className="why-modal" role="dialog" aria-modal="true" aria-label={title} data-cancel-picker>
      <button type="button" className="why-back" aria-label="Keep going" disabled={waiting} onClick={leave} />
      <div className="why-card tc-card pay-reject-confirm">
        <p className="proof-line pay-reject-title">{title}</p>
        <p className="pay-final-line">{t("cancel.sub")}</p>
        {other ? (
          <form
            className="cx-other"
            onSubmit={(e) => {
              e.preventDefault();
              pick("other");
            }}
          >
            <p className="cx-picked">{reasonLabel("other", t)}</p>
            <input
              ref={noteRef}
              type="text"
              className="cx-note"
              aria-label={t("cancel.note")}
              placeholder={t("cancel.note")}
              value={note}
              disabled={waiting}
              onChange={(e) => setNote(clipNote(e.target.value))}
            />
            <button type="submit" className="verify-reject" disabled={waiting}>
              {waiting ? "Cancelling…" : "Cancel checkout"}
            </button>
          </form>
        ) : (
          <div className="cx-reasons">
            {WAITER_CANCEL_REASONS.map((r) => (
              <button key={r} type="button" className="cx-reason" data-reason={r} disabled={waiting} onClick={() => pick(r)}>
                {waiting && picked === r ? "Cancelling…" : reasonLabel(r, t)}
              </button>
            ))}
          </div>
        )}
        <button ref={keep} type="button" className="quiet cx-keep" disabled={waiting} onClick={leave}>
          Keep going
        </button>
      </div>
    </div>,
    document.body,
  );
}
