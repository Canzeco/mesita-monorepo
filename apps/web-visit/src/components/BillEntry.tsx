"use client";

import { useEffect, useRef, useState } from "react";
import { amountText, moneyLabel, moneyParts, readAmount } from "@mesita/place-profile/lib/money";
import { amountParts, CODE_DIGITS, type Key, percentTip, pressAmount, pressCode, tipFor } from "@/lib/waiter-pad";

// THE WAITER'S FOUR STEPS, one thing per screen, on keys drawn in the page
// (MESITA-4871). The scan of the guest's QR opens the bill (MESITA-5464).
//
//   Guest    whose QR it is, on every checkout (MESITA-5727), and the
//            waiter's code on the same screen where codes are on (MESITA-5793)
//   Bill     the bill, before tip; then the tip, 10 · 15 · 20% · Other, nothing is no tip; Send bill
//   Payment  the handshake: this tap and the guest's Pay, in any order
//   Receipt  what was paid
//
// The tip is never picked for the guest.

const KEYS: Key[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];
const REARM_MS = 700;
const TIP_PCTS = [10, 15, 20] as const;

// GUEST (MESITA-5271, on every checkout since MESITA-5727): "Is this your
// guest?" is a step of its own; a read without guest_check leaves it out.
export const WAITER_STEPS = ["Bill", "Payment", "Receipt"] as const;
export const WAITER_STEPS_WITH_GUEST = ["Guest", "Bill", "Payment", "Receipt"] as const;
export type WaiterStep = (typeof WAITER_STEPS_WITH_GUEST)[number];

/** The counter spot once the clock no longer matters (MESITA-5290): the
 *  outcome in its status box. */
export function TimerOutcome({ label, tone }: { label: string; tone: "amber" | "green" | "grey" }) {
  return (
    <span className={`wp-outcome wp-outcome-${tone}`} data-ticket-clock="outcome">
      {label}
    </span>
  );
}

/** Where the waiter is; a picture, not buttons. ONE STRIP AT THE TOP (Pato,
 *  MESITA-5290: "the counter must be on top of the progress bar"): the
 *  ticket's counter, then the step bar under it. */
export function WaiterSteps({ at, onBack, busy, end, guest = false, timer, waiter }: { at: WaiterStep; onBack?: () => void; busy?: boolean; end?: React.ReactNode; guest?: boolean; timer?: React.ReactNode; waiter?: string | null }) {
  const steps: readonly WaiterStep[] = guest ? WAITER_STEPS_WITH_GUEST : WAITER_STEPS;
  return (
    <div className="wp-strip">
    {timer ? <div className="wp-clock">{timer}</div> : null}
    {/* The code's name, small, from the amount on (MESITA-5793). */}
    {waiter ? <p className="wp-waiter">{guestWords().waiter(waiter)}</p> : null}
    <div className="wp-head">
      {onBack ? (
        <button type="button" className="wp-back" aria-label="Back" disabled={busy} onClick={onBack}>
          ‹
        </button>
      ) : null}
      <ol className="wp-steps">
        {steps.map((s, i) => (
          <li key={s} aria-current={s === at ? "step" : undefined} className={i <= steps.indexOf(at) ? "wp-on" : undefined}>
            {s}
          </li>
        ))}
      </ol>
      {/* The ticket's ✕ (MESITA-5236). */}
      {end}
    </div>
    </div>
  );
}

function Keypad({ onKey, dot, onEnter }: { onKey: (k: Key) => void; dot?: boolean; onEnter: () => void }) {
  // A hardware keyboard types too. A focused button keeps its own Enter.
  const latest = useRef({ onKey, onEnter });
  useEffect(() => {
    latest.current = { onKey, onEnter };
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A dialog over the page (the ✕'s confirm, Why) takes the keys.
      if (document.querySelector('[aria-modal="true"]')) return;
      if (/^\d$/.test(e.key)) latest.current.onKey(e.key as Key);
      else if (e.key === "." && dot) latest.current.onKey(".");
      else if (e.key === "Backspace") latest.current.onKey("back");
      else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) latest.current.onEnter();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [dot]);
  return (
    <div className="wp-pad">
      {KEYS.map((k) =>
        k === "." && !dot ? (
          <span key={k} />
        ) : (
          <button key={k} type="button" className="wp-key" aria-label={k === "back" ? "Delete" : k === "." ? "Decimal point" : k} onClick={() => onKey(k)}>
            {k === "back" ? "⌫" : k}
          </button>
        ),
      )}
    </div>
  );
}

/** The prefix the typed amount reads with (MESITA-5860, Genesis Rule 4):
 *  "MX$", "US$", "CA$", "€", the one money format's own, so the big amount
 *  and the line under it never disagree. No currency, no prefix: a guessed
 *  "$" reads as pesos in Mexico and as dollars everywhere else. */
export function amountPrefix(currency: string | null): string {
  if (!currency) return "";
  // The one format's own mark (MESITA-5889); a code with none reads by name.
  const p = moneyParts(0, currency);
  return (p.prefix || p.suffix).trim();
}

function Amount({ text, label, currency }: { text: string; label: string; currency: string | null }) {
  const { typed, ghost } = amountParts(text);
  const prefix = amountPrefix(currency);
  return (
    <div className="wp-amount" role="status" aria-label={`${label} ${text || "0"}${currency ? ` ${currency.toUpperCase()}` : ""}`}>
      <span aria-hidden>
        {prefix ? <span className={text === "" ? "wp-cur wp-ghost" : "wp-cur"}>{prefix}</span> : null}
        {typed}
        <span className="wp-ghost">{ghost}</span>
      </span>
    </div>
  );
}

const Alert = ({ text }: { text: string | null }) =>
  text ? (
    <p className="proof-status warn" role="alert">
      {text}
    </p>
  ) : null;

/** THE GUEST SCREEN'S WORDS (MESITA-5793), English or Spanish by the
 *  waiter's browser language, as CHECKOUT_LIMIT_WORDS in bill-api.ts. */
export const GUEST_WORDS = {
  en: {
    title: "Is this your guest?",
    anon: "A Mesita guest",
    noPhoto: "No photo, ask their name",
    codeAsk: "Type your waiter code",
    checking: "Checking…",
    yes: "Yes, this is my guest",
    no: "Not this guest",
    closing: "Closing…",
    noCodes: "This place has no waiter codes yet. Ask the owner to create them.",
    wrong: (left: number | null) => (left === null ? "Wrong code. Try again." : left === 1 ? "Wrong code. 1 try left." : `Wrong code. ${left} tries left.`),
    failed: "Couldn't reach Mesita. Tap again.",
    ended: "Checkout ended",
    endedNotGuest: "You said this is not your guest. Nothing was sent.",
    endedLocked: "Too many wrong codes. Nothing was sent.",
    endedPlain: "Nothing was sent.",
    scanAgain: "Scan your guest's QR.",
    waiter: (name: string) => `Waiter: ${name}`,
  },
  es: {
    title: "¿Es tu cliente?",
    anon: "Un cliente de Mesita",
    noPhoto: "Sin foto, pregúntale su nombre",
    codeAsk: "Escribe tu código de mesero",
    checking: "Revisando…",
    yes: "Sí, es mi cliente",
    no: "No es mi cliente",
    closing: "Cerrando…",
    noCodes: "Este lugar aún no tiene códigos de mesero. Pídele al dueño que los cree.",
    wrong: (left: number | null) => (left === null ? "Código incorrecto. Inténtalo de nuevo." : left === 1 ? "Código incorrecto. Queda 1 intento." : `Código incorrecto. Quedan ${left} intentos.`),
    failed: "No se pudo conectar con Mesita. Toca de nuevo.",
    ended: "Checkout terminado",
    endedNotGuest: "Dijiste que no es tu cliente. No se envió nada.",
    endedLocked: "Demasiados códigos incorrectos. No se envió nada.",
    endedPlain: "No se envió nada.",
    scanAgain: "Escanea el QR de tu cliente.",
    waiter: (name: string) => `Mesero: ${name}`,
  },
} as const;
export type GuestWords = (typeof GUEST_WORDS)["en" | "es"];
export function guestWords(language?: string): GuestWords {
  const lang = language ?? (typeof navigator === "undefined" ? undefined : navigator.language);
  return lang?.toLowerCase().startsWith("es") ? GUEST_WORDS.es : GUEST_WORDS.en;
}

/** The step of the waiter's code on the guest screen (MESITA-5773's
 *  code_step): needed shows the pad, no_codes says why the checkout cannot
 *  go on, off (and done) the one Yes. */
export type GuestCodeStep = "off" | "needed" | "done" | "no_codes";

/** ONE SCREEN AFTER THE SCAN (MESITA-5793): whose QR it is, and who the
 *  waiter is. With waiter codes on, a right code is the confirmation: the
 *  single act that says "this is my guest, and I am this waiter"; the pad
 *  sends it at the last digit. Off, one "Yes, this is my guest". The code
 *  lives only in this screen's state: never stored. */
export function GuestCheck({
  name,
  photo,
  codeStep,
  checking,
  closing,
  error,
  clear,
  shake,
  onCode,
  onYes,
  onNo,
  timer,
  cancel,
  top,
}: {
  name: string | null;
  photo: string | null;
  codeStep: GuestCodeStep;
  /** A code is being checked. */
  checking: boolean;
  /** "Not this guest" is being sent. */
  closing: boolean;
  error: string | null;
  /** Any change clears the pad: a wrong code, or one that did not reach Mesita. */
  clear: number;
  /** The last clear was a wrong code: the dots shake. */
  shake: boolean;
  onCode: (code: string) => void;
  onYes: () => void;
  onNo: () => void;
  timer?: React.ReactNode;
  cancel?: React.ReactNode;
  /** Under the step bar: the amber "Reconnecting…" (MESITA-5812). */
  top?: React.ReactNode;
}) {
  const w = guestWords();
  const [code, setCode] = useState("");
  const [seen, setSeen] = useState(clear);
  // A wrong or lost code clears the pad (state adjusted while rendering, not in an effect).
  if (seen !== clear) {
    setSeen(clear);
    setCode("");
  }
  const busy = checking || closing;
  const pad = codeStep === "needed";
  const press = (k: Key) => {
    if (busy) return;
    const next = pressCode(code, k);
    setCode(next);
    if (next.length === CODE_DIGITS && next !== code) onCode(next);
  };
  return (
    <main className="wp" data-bill="guest" data-code={codeStep}>
      <WaiterSteps at="Guest" end={cancel} guest timer={timer} />
      {top}
      <div className="wp-body">
        <h1 className="wp-title">{w.title}</h1>
        <span className={pad ? "wp-face wp-face-sm" : "wp-face"} aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={photo} alt="" /> : (name ?? "?").slice(0, 1).toUpperCase()}
        </span>
        <p className="wp-name">{name ?? w.anon}</p>
        {photo ? null : <p className="wp-line">{w.noPhoto}</p>}
        {pad ? (
          <>
            <p className="wp-line">{checking ? w.checking : w.codeAsk}</p>
            {/* The digits typed, as dots: the code is never shown. */}
            <div key={clear} className={shake ? "wp-dots wp-shake" : "wp-dots"} role="status" aria-label={`${code.length} / ${CODE_DIGITS}`}>
              {Array.from({ length: CODE_DIGITS }, (_, i) => (
                <i key={i} className={i < code.length ? "wp-dot-on" : undefined} />
              ))}
            </div>
          </>
        ) : null}
        {codeStep === "no_codes" ? (
          <p className="proof-status warn" role="alert">
            {w.noCodes}
          </p>
        ) : null}
        <Alert text={error} />
      </div>
      {pad ? (
        <>
          <Keypad onKey={press} onEnter={() => undefined} />
          <button type="button" className="wp-no" disabled={busy} onClick={onNo}>
            {closing ? w.closing : w.no}
          </button>
        </>
      ) : codeStep === "no_codes" ? null : (
        <div className="wp-actions wp-half">
          <button type="button" className="wp-no" disabled={busy} onClick={onNo}>
            {closing ? w.closing : w.no}
          </button>
          <button type="button" className="wp-go wp-yes" disabled={busy} onClick={onYes}>
            {w.yes}
          </button>
        </div>
      )}
    </main>
  );
}

/** THE MONEY THE TIP STEP PRINTS (MESITA-5830, Genesis Rule 4): the "Bill ·
 *  Total" line and each percent's chip, in the bill's own currency. No
 *  currency, no amounts: a guessed one reads US$ at a place that charges
 *  pesos. */
export function entryMoney(currency: string | null, billCents: number, tipCents: number): { line: string; chips: string[] } | null {
  if (!currency) return null;
  const m = (c: number) => moneyLabel(c, currency);
  return {
    line: `Bill ${m(billCents)} · Total ${m(billCents + tipCents)}`,
    chips: TIP_PCTS.map((p) => m(percentTip(billCents, p))),
  };
}

export type BillEntryProps = {
  /** The bill's currency (ISO 4217, any case), from the server's bill. Null
   *  while the caller has not read it: then no amount is printed. */
  currency: string | null;
  /** Cents to start from, on an edit. */
  start?: { bill: number; tip: number };
  busy: boolean;
  error: string | null;
  /** Above the amount: the test band, or why it is typed again. */
  top?: React.ReactNode;
  /** Every key, for the guest's screen (MESITA-4883). */
  onTyping?: (billCents: number, tipCents: number, step: "bill" | "tip") => void;
  onSend: (billCents: number, tipCents: number) => void;
  /** Back only navigates: the ticket stays live. */
  onLeave?: () => void;
  /** MESITA-5236: the ticket's timer, beside the title from the first key,
   *  and its ✕ in the step bar. */
  timer?: React.ReactNode;
  cancel?: React.ReactNode;
  /** MESITA-5271: the place asks "Is this your guest?", so the bar names it. */
  guest?: boolean;
  /** MESITA-5793: the waiter's code name, small in the strip. */
  waiter?: string | null;
};

export function BillEntry({ currency, start, busy, error, top, onTyping, onSend, onLeave, timer, cancel, guest, waiter }: BillEntryProps) {
  const [step, setStep] = useState(0);
  const [bill, setBill] = useState(start?.bill ? amountText(start.bill) : "");
  // A tip is a picked percent, which follows the bill, or typed.
  const [picked, setPicked] = useState<number | null>(() =>
    start?.tip ? (TIP_PCTS.find((p) => percentTip(start.bill, p) === start.tip) ?? null) : null,
  );
  const [typed, setTyped] = useState(start?.tip && picked === null ? amountText(start.tip) : "");
  const [other, setOther] = useState(false);
  const tipAt = useRef(0);
  const billCents = readAmount(bill);
  const tipCents = tipFor(billCents, picked, typed);
  const tip = picked === null ? typed : tipCents > 0 ? amountText(tipCents) : "";
  const money = entryMoney(currency, billCents ?? 0, tipCents);
  const typing = other || (tipCents > 0 && picked === null);
  const ready = !busy && billCents !== null;

  useEffect(() => {
    onTyping?.(billCents ?? 0, tipCents, step === 0 ? "bill" : "tip");
  }, [onTyping, billCents, tipCents, step]);

  const go = () => {
    if (!ready || billCents === null) return;
    if (step === 0) {
      tipAt.current = Date.now();
      return setStep(1);
    }
    // Next and Send bill are one spot: a second tap is not a bill with no tip.
    if (Date.now() - tipAt.current < REARM_MS) return;
    onSend(billCents, tipCents);
  };

  return (
    <main className="wp" data-bill="type" data-step={step === 0 ? "bill" : "tip"}>
      <WaiterSteps at="Bill" busy={busy} onBack={step > 0 ? () => setStep(0) : onLeave} end={cancel} guest={guest} timer={timer} waiter={waiter} />
      {top}
      <div className="wp-body">
        <h1 className="wp-title">{step === 0 ? "How much is the bill?" : "Tip? Ask the guest"}</h1>
        {step === 0 ? (
          <>
            <Amount text={bill} label="Bill" currency={currency} />
            <p className="wp-line">Before tip</p>
          </>
        ) : (
          <>
            <Amount text={tip} label="Tip" currency={currency} />
            {money ? <p className="wp-line">{money.line}</p> : null}
            <div className="wp-tips" role="group" aria-label="Tip">
              {TIP_PCTS.map((p, i) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={picked === p}
                  onClick={() => {
                    setOther(false);
                    setTyped("");
                    setPicked(picked === p ? null : p);
                  }}
                >
                  <b>{p}%</b>
                  {money?.chips[i]}
                </button>
              ))}
              {/* OTHER (Pato, MESITA-4878: "10 15 20 other"): typed on the keys. */}
              <button
                type="button"
                aria-pressed={typing}
                onClick={() => {
                  setOther(true);
                  if (!typing) setTyped("");
                  setPicked(null);
                }}
              >
                <b>Other</b>
                Type it
              </button>
            </div>
            {billCents !== null && tipCents * 2 > billCents ? (
              <p className="proof-status warn" role="status">
                Tip is more than half the bill. Check it.
              </p>
            ) : null}
          </>
        )}
        <Alert text={error} />
      </div>
      <Keypad
        dot
        onKey={(k) => {
          if (step === 0) return setBill((t) => pressAmount(t, k));
          // A key over a picked percent starts a new amount.
          const fresh = picked !== null;
          setOther(true);
          setPicked(null);
          setTyped((t) => pressAmount(fresh ? "" : t, k));
        }}
        onEnter={go}
      />
      <button type="button" className="wp-go" disabled={!ready} onClick={go}>
        {busy ? "Sending…" : step === 0 ? "Next" : tipCents === 0 ? "Send bill, no tip" : "Send bill"}
      </button>
    </main>
  );
}
