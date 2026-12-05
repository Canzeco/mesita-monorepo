"use client";

// THE PARTNER CODE FIELD (MESITA-5761; Genesis I2, point 20): one field, on
// the add-a-place card and on the Upgrade page. Pato: the checkout
// "validates the code as it is typed and says what is wrong: 'This code
// doesn't exist' or 'This code has expired'"; "a valid code reduces the
// total by exactly 10%".
//
// Shown only while the server says partner codes are on (lib/api/
// partner-code.ts apiPartnerCodesOn, the check's light probe). Typing turns
// letters to capitals; once the text could be a code (4 to 15 letters and
// digits) a short pause, or leaving the field, asks
// consumer-partner-code-check (MESITA-5894: nothing shorter is sent, so no
// limit slot is spent on it; leaving the field with a shorter one says the
// code doesn't exist without asking):
//
//   ok         a tick and "10% off": every total on the screen and on the
//              pay button turns to the server's charge for that amount (the
//              check prices each list amount the screen passes in
//              `listCents`; charge()), the list price struck through beside
//              it;
//   refused    the server's sentence in the guest's language: "This code
//              doesn't exist", "This code has expired", "You can't use your
//              own code", or the wait line after too many tries, which asks
//              again by itself once the server's retry_at has passed.
//
// While a typed code is unchecked, being checked or refused, `blocking` is
// true and the screen keeps Pay off; an empty field is no code and the list
// price. The start sends `applied.code`, checks it again and prices the
// payment; a code it refuses comes back through refuse(), and so does
// partner_codes_off (codes were turned off after the field showed): the
// field says so, and once the guest clears it Pay shows the list price.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";

import {
  apiPartnerCodeCheck,
  apiPartnerCodesOn,
  couldBeCode,
  normalizeTypedCode,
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
/** The longest a limit's re-check is put off in one timer (setTimeout's own cap). */
const MAX_TIMER_MS = 2 ** 31 - 1;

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
      partner_codes_off: "Partner codes aren't available right now. Remove the code to pay the full price",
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
      partner_codes_off: "Los códigos de partner no están disponibles ahora. Quita el código para pagar el precio completo",
    },
  },
} as const;

/** One check's answer: for which code, and (an ok one) for which amounts. */
type Checked = { code: string; amounts: string; answer: PartnerCodeAnswer };

/** The amounts as one key: sorted, each once. Pure. */
const amountsKey = (cents: readonly number[]): string =>
  [...new Set(cents.filter((n) => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b).join(",");

/** Does this answer still stand for this code and these amounts? An ok
 *  answer only for the amounts it priced; an error never; a limit only
 *  until its retry_at (one without a time stands for the automatic checks
 *  only, which never re-ask a limit; leaving the field asks again). Pure. */
export function answerStands(checked: Checked | null, code: string, amounts: string, now: number): boolean {
  if (!checked || checked.code !== code) return false;
  const a = checked.answer;
  if (a.status === "ok") return checked.amounts === amounts;
  if (a.status === "error") return false;
  if (a.status === "limit") return a.retryAt != null && a.retryAt > now;
  return true;
}

export type PartnerCode = {
  /** The field shows: partner codes are on. */
  on: boolean;
  /** The code the check answered ok for, with its percent; null: no code. */
  applied: { code: string; discountPercent: number } | null;
  /** A typed code is unchecked, being checked or refused: Pay stays off. */
  blocking: boolean;
  /** What a payment listed at `listCents` charges with the applied code:
   *  the server's own figure for an amount passed in `listCents`. */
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
 *  `placeId`: the place being paid for, when it exists. `listCents`: every
 *  list amount the screen shows or charges; the check prices each one. */
export function usePartnerCode({
  enabled,
  placeId = null,
  listCents = [],
}: {
  enabled: boolean;
  placeId?: string | null;
  listCents?: readonly number[];
}): PartnerCode {
  const getSupabase = useLazyBrowserSupabase();
  const [on, setOn] = useState(false);
  const [text, setTextRaw] = useState("");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const seq = useRef(0);
  const amounts = amountsKey(listCents);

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
      if (!couldBeCode(typed)) return;
      const mine = ++seq.current;
      const priced = amounts;
      setChecking(typed);
      const cents = priced ? priced.split(",").map(Number) : [];
      void apiPartnerCodeCheck(getSupabase(), { code: typed, placeId, listCents: cents }).then((answer) => {
        if (seq.current !== mine) return;
        setChecking(null);
        setChecked({ code: typed, amounts: priced, answer });
      });
    },
    [getSupabase, placeId, amounts],
  );

  // A pause in typing checks the code once, and only a text that could be
  // a code: a shorter one spends no slot. New amounts check a good code again.
  useEffect(() => {
    if (!on || !couldBeCode(code)) return;
    if (answerStands(checked, code, amounts, Date.now())) return;
    if (checked?.code === code && checked.answer.status === "limit") return; // the timer below
    if (checking === code) return;
    const timer = setTimeout(() => check(code), CHECK_AFTER_MS);
    return () => clearTimeout(timer);
    // `checked` and `checking` only gate; a new answer must not re-arm it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, code, amounts, check]);

  // Too many tries: ask again by itself once the server's retry_at passes.
  const retryAt = checked?.answer.status === "limit" ? (checked.answer.retryAt ?? null) : null;
  const limitedCode = retryAt !== null ? checked?.code : null;
  useEffect(() => {
    if (!on || retryAt === null || !limitedCode || limitedCode !== code) return;
    const timer = setTimeout(() => check(code), Math.min(MAX_TIMER_MS, Math.max(0, retryAt - Date.now()) + 250));
    return () => clearTimeout(timer);
  }, [on, retryAt, limitedCode, code, check]);

  const setText = (next: string) => {
    const upper = next.replace(/[a-z]/g, (c) => c.toUpperCase());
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
    if (!couldBeCode(code)) {
      // Too short or not letters and digits: no code has that shape, and
      // the server is not asked.
      seq.current += 1;
      setChecking(null);
      setChecked({ code, amounts, answer: { status: "not_found", message: null } });
      return;
    }
    if (answerStands(checked, code, amounts, Date.now())) return;
    check(code);
  };

  const okAnswer =
    on && code && checked?.code === code && checked.amounts === amounts && checked.answer.status === "ok"
      ? checked.answer
      : null;
  const applied = okAnswer ? { code: okAnswer.code, discountPercent: okAnswer.discountPercent } : null;

  return {
    on,
    applied,
    blocking: on && code !== "" && applied === null,
    charge: (list) => (okAnswer ? (okAnswer.prices.get(list) ?? list) : list),
    refuse: (status, message) => {
      seq.current += 1;
      setChecking(null);
      setChecked({ code, amounts, answer: { status, message, retryAt: null } });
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
