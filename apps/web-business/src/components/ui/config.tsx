"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

// Shared admin config kit — `@/components/ui/config`.
// Light-themed; semantic tokens only. Canonical for new config pages
// (see docs/design/console-kits.md). Config pages
// import from here.

/** The bordered well every labelled config field sits in. */
const FIELD_WELL = "border-border bg-background flex flex-col gap-2 rounded-xl border p-4";

export function Switch({
  on,
  pending,
  onClick,
  label,
}: {
  on: boolean;
  pending: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={on}
      aria-label={label}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
        // ON wears the brand's near-black, Mesita Business's action colour.
        on ? "bg-action-business" : "bg-foreground/25"
      }`}
    >
      <span
        className={`bg-action-business-foreground inline-block h-5 w-5 rounded-full shadow transition-transform ${
          on ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

/** A keystroke the operator may keep. Empty, "0." and "0" are drafts, not rejections. */
export function numberDraftAllowed(raw: string, decimals: boolean, min: number): boolean {
  if (raw === "") return true;
  const negative = min < 0;
  const re = decimals
    ? negative
      ? /^-?\d*\.?\d*$/
      : /^\d*\.?\d*$/
    : negative
      ? /^-?\d*$/
      : /^\d*$/;
  return re.test(raw);
}

/**
 * A finished draft becomes a number. `null` means leave the stored value:
 * the draft is unfinished, or it is outside the range and `clamp` is off
 * (live typing). Blur passes `clamp` so a finished number lands inside
 * min–max. Decimal knobs keep two places.
 */
export function commitNumberDraft(
  raw: string,
  opts: { decimals: boolean; min: number; max: number; clamp: boolean },
): number | null {
  const body = opts.decimals ? raw.trim().replace(",", ".") : raw.trim();
  if (!numberDraftAllowed(body, opts.decimals, opts.min)) return null;
  if (body === "" || body === "-" || body === "." || body === "-." || body.endsWith(".")) return null;
  const n = Number(body);
  if (!Number.isFinite(n)) return null;
  const rounded = opts.decimals ? Math.round(n * 100) / 100 : Math.round(n);
  if (!opts.clamp && (rounded < opts.min || rounded > opts.max)) return null;
  return Math.max(opts.min, Math.min(opts.max, rounded));
}

export function NumberField({
  icon,
  label,
  value,
  min,
  max,
  decimals,
  onChange,
  disabled,
  hint,
}: {
  icon?: React.ReactNode;
  label: string;
  value: number;
  min: number;
  max: number;
  decimals?: boolean;
  onChange: (v: number) => void;
  disabled: boolean;
  /** One line under the input, inside the field's own card: what moving
   *  the number does, seen while it is edited. */
  hint?: React.ReactNode;
}) {
  // Text, not type=number: the spinner steps by 0.25, and a controlled
  // number snaps "0." and a cleared field back to the minimum, so a value
  // like 0.5 cannot be typed (MESITA-2733).
  const [draft, setDraft] = useState<string | null>(null);
  const fractional = !!decimals;
  const shown = draft ?? String(value);

  function apply(raw: string, clamp: boolean) {
    const next = commitNumberDraft(raw, {
      decimals: fractional,
      min,
      max,
      clamp,
    });
    if (next != null && next !== value) onChange(next);
  }

  return (
    <label className={FIELD_WELL}>
      <span className="flex items-start justify-between gap-3">
        {icon ? (
          <span className="flex min-w-0 items-start gap-2 text-sm font-medium leading-snug">
            {icon}
            {label}
          </span>
        ) : (
          <span className="text-sm font-medium leading-snug">{label}</span>
        )}
        <span className="text-muted-foreground type-meta shrink-0 tabular-nums">
          {min}–{max}
        </span>
      </span>
      <input
        type="text"
        inputMode={fractional ? "decimal" : "numeric"}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        value={shown}
        disabled={disabled}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const next = fractional ? e.target.value.replace(",", ".") : e.target.value;
          if (!numberDraftAllowed(next, fractional, min)) return;
          setDraft(next);
          apply(next, false);
        }}
        onBlur={() => {
          if (draft != null) apply(draft, true);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="border-border bg-card focus:border-foreground h-9 w-full rounded-lg border px-3 text-right text-sm tabular-nums outline-none disabled:opacity-50"
      />
      {hint ? <span className="text-muted-foreground type-meta">{hint}</span> : null}
    </label>
  );
}

export type QueryCapRung = {
  key: string;
  label: string;
  icon: React.ReactNode;
  value: number;
  onChange: (value: number) => void;
  /** Per-rung ceiling. Falls back to the control `max`. */
  max?: number;
};

// The primary button is the page's main action: the brand's near-black with
// its page-ground words (--action-business, docs/brand/colour.md Action colours; MESITA-5673).
const BUTTON_TONE = {
  primary: "bg-action-business text-action-business-foreground hover:opacity-90",
  secondary:
    "border-border text-muted-foreground hover:bg-muted hover:text-foreground border",
  /** Filled destructive red (a reset, a removal). `size="icon"` is quiet: glyph, red on hover. */
  danger: "bg-destructive text-destructive-foreground hover:opacity-90",
  ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
} as const;

const BUTTON_SIZE = {
  md: "h-10 px-5 text-sm",
  sm: "h-8 px-3 text-xs",
  icon: "h-8 w-8 p-0",
} as const;

const BUTTON_ICON_DANGER =
  "text-muted-foreground hover:bg-destructive/10 hover:text-destructive";

/** Config-skin button. `danger` is the destructive fill, never the Reserve red. */
export function Button({
  tone = "primary",
  size = "md",
  pending = false,
  disabled,
  type = "button",
  onClick,
  icon,
  title,
  "aria-label": ariaLabel,
  children,
}: {
  tone?: keyof typeof BUTTON_TONE;
  size?: keyof typeof BUTTON_SIZE;
  pending?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  /** Leading glyph on labelled buttons; omitted while `pending`. */
  icon?: React.ReactNode;
  title?: string;
  "aria-label"?: string;
  children: React.ReactNode;
}) {
  const toneClass =
    size === "icon" && tone === "danger" ? BUTTON_ICON_DANGER : BUTTON_TONE[tone];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || pending}
      title={title}
      aria-label={ariaLabel}
      className={
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 " +
        toneClass +
        " " +
        BUTTON_SIZE[size]
      }
    >
      {pending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : size === "icon" ? (
        children
      ) : (
        icon
      )}
      {size === "icon" ? null : children}
    </button>
  );
}

