"use client";

// The Premier page's referral code (MESITA-5763, MESITA-6554): the field an
// owner types a code in, and the strip that shows the code saved for the
// place. PremierPanel owns the checking and the saving; these only draw.

import { INPUT_BASE } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import type { SavedPartnerCode } from "@/lib/api/premier";
import { cn } from "@/lib/utils";

/** A code as it is stored: capitals and digits, at most 15 (partner_codes.code). */
const CODE_MAX = 15;

/** The Partner code field's state: nothing typed, waiting for the pause or
 *  the server, a valid code (as stored, with its percent), or the sentence
 *  for what is wrong. */
export type CodeState =
  | { kind: "empty" }
  | { kind: "checking" }
  | { kind: "ok"; code: string; percent: number }
  | { kind: "bad"; message: string };

/** The typed text as a code: no spaces, capitals. */
export function asCode(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase().slice(0, CODE_MAX);
}

/** The place's saved code (MESITA-6554): the code, a green "20% off" box
 *  (or why it no longer works), Change and Remove. */
export function SavedCodeStrip({
  saved,
  disabled,
  onChange,
  onRemove,
}: {
  saved: SavedPartnerCode;
  disabled: boolean;
  onChange: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const ok = saved.status === "ok";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-mono text-ds-callout font-semibold tracking-wider">{saved.code}</span>
        {ok ? (
          <span className="bg-status-green text-status-green-foreground rounded-full px-3 py-0.5 text-ds-subhead font-semibold">
            {t("premier.percentOff", { percent: saved.discount_percent ?? 0 })}
          </span>
        ) : null}
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={onChange}
            disabled={disabled}
            className="border-border hover:bg-muted h-9 rounded-full border px-4 text-ds-subhead font-semibold disabled:opacity-60"
          >
            {t("premier.savedCodeChange")}
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            className="border-border hover:bg-muted h-9 rounded-full border px-4 text-ds-subhead font-semibold disabled:opacity-60"
          >
            {t("premier.savedCodeRemove")}
          </button>
        </span>
      </div>
      <p className={cn("text-ds-subhead", ok ? "text-muted-foreground" : "text-destructive")} role="status">
        {ok ? t("premier.savedCodeNote") : t(`premier.savedRefused.${saved.status}`)}
      </p>
    </div>
  );
}

/** The optional Partner code: capitals as typed, then a tick and the
 *  discount, or the server's sentence for what is wrong. With a saved code
 *  (MESITA-6554) it is the change, and Cancel goes back to the strip. */
export function PartnerCodeField({
  value,
  state,
  disabled,
  onChange,
  onCancel = null,
}: {
  value: string;
  state: CodeState;
  disabled: boolean;
  onChange: (v: string) => void;
  onCancel?: (() => void) | null;
}) {
  const t = useT();
  const bad = state.kind === "bad";
  return (
    <div className="flex flex-col gap-2 sm:max-w-xs">
      <label htmlFor="partner-code" className="text-ds-subhead font-medium">
        {t("premier.label.code")}{" "}<span className="text-muted-foreground font-normal">{t("premier.label.optional")}</span>
      </label>
      <div className="flex items-center gap-2">
      <input
        id="partner-code"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        maxLength={CODE_MAX}
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-invalid={bad || undefined}
        aria-describedby="partner-code-state"
        className={cn(INPUT_BASE, "h-11 min-w-0 flex-1 px-4 font-mono text-ds-callout tracking-wider uppercase sm:text-ds-subhead", bad && "border-destructive/60")}
      />
      {onCancel ? (
        <button
          type="button"
          onClick={onCancel}
          disabled={disabled}
          className="border-border hover:bg-muted h-11 shrink-0 rounded-full border px-4 text-ds-subhead font-semibold disabled:opacity-60"
        >
          {t("premier.codeCancel")}
        </button>
      ) : null}
      </div>
      <p id="partner-code-state" role="status" aria-live="polite" className="min-h-5 text-ds-subhead">
        {state.kind === "checking" ? <span className="text-muted-foreground">{t("premier.checking")}</span> : null}
        {state.kind === "ok" ? (
          <span className="text-status-green-foreground font-medium">
            <span aria-hidden>✓ </span>
            {t("premier.percentOff", { percent: state.percent })}
          </span>
        ) : null}
        {bad ? <span className="text-destructive">{state.message}</span> : null}
      </p>
    </div>
  );
}
