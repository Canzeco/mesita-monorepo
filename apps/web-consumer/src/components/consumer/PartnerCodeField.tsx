"use client";

// THE PARTNER CODE FIELD (MESITA-5761; Genesis I2, point 20): one field, on
// the add-a-place card and on the Upgrade page. Pato: the checkout
// "validates the code as it is typed and says what is wrong: 'This code
// doesn't exist' or 'This code has expired'"; "a valid code reduces the
// total by exactly 10%".
//
// Shown only while the server says partner codes are on (lib/api/
// partner-code.ts partnerCodesOn). Typing turns to capitals; after a short
// pause, or on leaving the field, consumer-partner-code-check answers:
//
//   ok         a tick and "10% off": every total on the screen and on the
//              pay button turns to the discounted one, the list price struck
//              through beside it (charge());
//   refused    the server's sentence in the guest's language: "This code
//              doesn't exist", "This code has expired", "You can't use your
//              own code", or the wait line after too many tries.
//
// While a typed code is unchecked, being checked or refused, `blocking` is
// true and the screen keeps Pay off; an empty field is no code and the list
// price. The start sends `applied.code`, checks it again and prices the
// payment; a code it refuses comes back through refuse().

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";

import {
  apiPartnerCodeCheck,
  apiPartnerCodesOn,
  normalizeTypedCode,
  partnerChargeCents,
  type PartnerCodeAnswer,
  type PartnerCodeRefusal,
  type PartnerSentence,
} from "@/lib/api/partner-code";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useLocale } from "@/i18n/useT";
import { INPUT_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** How long typing must pause before the code is checked. */
const CHECK_AFTER_MS = 600;

type Lang = "en" | "es";
const langOf = (locale: string | null | undefined): Lang =>
  (locale ?? "").toLowerCase().startsWith("es") ? "es" : "en";

const WORDS = {
  en: {
    label: "Partner code (optional)",
    checking: "Checking the code…",
    off: (pct: number) => `${pct}% off`,
    failed: "Couldn't check this code. Try again.",
    refused: {
      not_found: "This code doesn't exist",
      expired: "This code has expired",
      own_code: "You can't use your own code",
      limit: "Too many codes tried. Try again later",
    },
  },
  es: {
    label: "Código de partner (opcional)",
    checking: "Revisando el código…",
    off: (pct: number) => `${pct}% de descuento`,
    failed: "No se pudo revisar el código. Intenta de nuevo.",
    refused: {
      not_found: "Este código no existe",
      expired: "Este código ya expiró",
      own_code: "No puedes usar tu propio código",
      limit: "Demasiados códigos probados. Intenta más tarde",
    },
  },
} as const;

type Checked = { code: string; answer: PartnerCodeAnswer };

export type PartnerCode = {
  /** The field shows: partner codes are on. */
  on: boolean;
  /** The code the check answered ok for, with its percent; null: no code. */
  applied: { code: string; discountPercent: number } | null;
  /** A typed code is unchecked, being checked or refused: Pay stays off. */
  blocking: boolean;
  /** What a payment listed at `listCents` charges with the applied code. */
  charge: (listCents: number) => number;
  /** A start refused the code (its own check): the field says why. */
  refuse: (status: PartnerCodeRefusal, message: PartnerSentence | null) => void;
  /** For <PartnerCodeField>. */
  text: string;
  setText: (text: string) => void;
  checkNow: () => void;
  checking: boolean;
  checked: Checked | null;
};

/** The field's state for one checkout. `enabled`: the screen sells something
 *  now (a paid card, a signed-in Upgrade page); off, no read is made.
 *  `placeId`: the place being paid for, when it exists. */
export function usePartnerCode({
  enabled,
  placeId = null,
}: {
  enabled: boolean;
  placeId?: string | null;
}): PartnerCode {
  const getSupabase = useLazyBrowserSupabase();
  const [on, setOn] = useState(false);
  const [text, setTextRaw] = useState("");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    apiPartnerCodesOn(getSupabase()).then((yes) => live && setOn(yes));
    return () => {
      live = false;
    };
  }, [enabled, getSupabase]);

  const code = normalizeTypedCode(text);

  const check = useCallback(
    (typed: string) => {
      if (!typed) return;
      const mine = ++seq.current;
      setChecking(typed);
      void apiPartnerCodeCheck(getSupabase(), { code: typed, placeId }).then((answer) => {
        if (seq.current !== mine) return;
        setChecking(null);
        setChecked({ code: typed, answer });
      });
    },
    [getSupabase, placeId],
  );

  // A pause in typing checks the code once.
  useEffect(() => {
    if (!on || !code) return;
    if (checked?.code === code && checked.answer.status !== "error") return;
    if (checking === code) return;
    const timer = setTimeout(() => check(code), CHECK_AFTER_MS);
    return () => clearTimeout(timer);
    // `checked` and `checking` only gate; a new answer must not re-arm it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, code, check]);

  const setText = (next: string) => {
    const upper = next.toUpperCase();
    setTextRaw(upper);
    if (!normalizeTypedCode(upper)) {
      // Cleared: no code, the list price, and any late answer dropped.
      seq.current += 1;
      setChecking(null);
      setChecked(null);
    }
  };

  const checkNow = () => {
    if (!code || checking === code) return;
    if (checked?.code === code && checked.answer.status !== "error") return;
    check(code);
  };

  const okAnswer =
    on && code && checked?.code === code && checked.answer.status === "ok" ? checked.answer : null;
  const applied = okAnswer ? { code: okAnswer.code, discountPercent: okAnswer.discountPercent } : null;

  return {
    on,
    applied,
    blocking: on && code !== "" && applied === null,
    charge: (listCents) => (applied ? partnerChargeCents(listCents, applied.discountPercent) : listCents),
    refuse: (status, message) => {
      seq.current += 1;
      setChecking(null);
      setChecked({ code, answer: { status, message } });
    },
    text,
    setText,
    checkNow,
    checking: checking !== null && checking === code,
    checked: checked?.code === code ? checked : null,
  };
}

/** The field itself: the label, the input, one status line. */
export function PartnerCodeField({
  state,
  disabled = false,
  className,
}: {
  state: PartnerCode;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  const lang = langOf(useLocale());
  const w = WORDS[lang];
  if (!state.on) return null;

  const answer = state.checked?.answer ?? null;
  const refused = answer && answer.status !== "ok" && answer.status !== "error" ? answer : null;
  const line = state.checking
    ? w.checking
    : answer?.status === "ok"
      ? w.off(answer.discountPercent)
      : refused
        ? (refused.message?.[lang] ?? w.refused[refused.status])
        : answer?.status === "error"
          ? w.failed
          : null;

  return (
    <div className={cn("flex w-full flex-col gap-1.5 text-left", className)} data-partner-code>
      <label htmlFor={id} className="text-foreground text-sm font-semibold">
        {w.label}
      </label>
      <input
        id={id}
        type="text"
        value={state.text}
        onChange={(e) => state.setText(e.target.value)}
        onBlur={state.checkNow}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            state.checkNow();
          }
        }}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-invalid={refused ? true : undefined}
        aria-describedby={`${id}-status`}
        className={cn(
          INPUT_CLASS,
          "font-semibold tracking-wide uppercase disabled:opacity-60",
          refused && "border-destructive focus:border-destructive",
        )}
        data-partner-code-input
      />
      <p
        id={`${id}-status`}
        aria-live="polite"
        className={cn(
          "flex min-h-4 items-center gap-1 text-xs",
          refused || answer?.status === "error" ? "text-destructive" : "text-muted-foreground",
          answer?.status === "ok" && !state.checking && "text-foreground font-semibold",
        )}
        data-partner-code-status={state.checking ? "checking" : (answer?.status ?? undefined)}
      >
        {state.checking ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : null}
        {answer?.status === "ok" && !state.checking ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
        {line}
      </p>
    </div>
  );
}

/** A total with a code applied: the list price struck through, then what
 *  is charged. Without a discount, the list price alone. */
export function StruckPrice({ list, now }: { list: string; now: string }) {
  if (list === now) return <>{now}</>;
  return (
    <>
      <s className="text-muted-foreground font-normal" data-partner-code-list>
        {list}
      </s>{" "}
      <span data-partner-code-total>{now}</span>
    </>
  );
}
