"use client";

import { useId, useState } from "react";
import { ChevronDown, Lock, Search } from "lucide-react";
import { cn } from "./cn";

import { Input, INPUT_FRAME_CLASS } from "./ui/input";
import { Textarea } from "./ui/textarea";

// Fields (MESITA-3948): one look — rounded-xl, bordered, 44px below sm and
// 40px above, 16px text below sm (iOS zoom). Every labelled field sits in
// FieldWell: label row, control, hint. `well` draws the bordered box config
// pages stack their knobs in.

function FieldWell({
  label,
  icon,
  hint,
  labelRight,
  well = false,
  as = "label",
  hintId,
  className,
  children,
}: {
  label: React.ReactNode;
  /** A leading mark next to the label (brand SVG or lucide). */
  icon?: React.ReactNode;
  hint?: React.ReactNode;
  /** A trailing accessory in the label row (an "Open ↗" link, a range). */
  labelRight?: React.ReactNode;
  /** The bordered box config pages use. */
  well?: boolean;
  /** `div` when the control is a group of buttons, not one input. */
  as?: "label" | "div";
  /** An id on the hint, for a control's aria-describedby. */
  hintId?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const Root = as;
  return (
    <Root
      className={cn(
        "flex min-w-0 flex-col",
        well ? "border-ds-separator bg-ds-paper gap-ds-sm rounded-ds-lg border p-ds-lg" : "gap-ds-sm",
        className,
      )}
    >
      <span className="flex min-h-4 items-start justify-between gap-ds-md">
        <span className="text-ds-muted text-ds-footnote flex min-w-0 items-start gap-ds-sm font-semibold">
          {icon}
          {label}
        </span>
        {labelRight}
      </span>
      {children}
      {hint ? (
        <span id={hintId} className="text-ds-muted text-ds-footnote">
          {hint}
        </span>
      ) : null}
    </Root>
  );
}

type InputProps = Omit<React.ComponentProps<"input">, "value" | "onChange" | "className">;

/** A text input. With a label it sits in FieldWell; without one it is a bare toolbar field. */
export function TextField({
  label,
  icon,
  hint,
  labelRight,
  leading,
  well,
  value,
  onChange,
  className,
  ...rest
}: InputProps & {
  label?: string;
  icon?: React.ReactNode;
  hint?: React.ReactNode;
  labelRight?: React.ReactNode;
  /** An adornment inside the input's left edge. */
  leading?: React.ReactNode;
  well?: boolean;
  value: string;
  /** Omitted = read-only. */
  onChange?: (v: string) => void;
  className?: string;
}) {
  const field = (
    <span className={cn("relative block", !label && className)}>
      {leading ? (
        <span className="pointer-events-none absolute top-1/2 left-ds-md flex -translate-y-1/2 items-center">
          {leading}
        </span>
      ) : null}
      <Input
        {...rest}
        value={value}
        readOnly={!onChange || rest.readOnly}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        leading={!!leading}
      />
    </span>
  );
  if (!label) return field;
  return (
    <FieldWell label={label} icon={icon} hint={hint} labelRight={labelRight} well={well} className={className}>
      {field}
    </FieldWell>
  );
}

/** An input with a leading search glyph. */
export function SearchField(props: Omit<Parameters<typeof TextField>[0], "leading" | "type">) {
  return (
    <TextField
      type="search"
      leading={<Search aria-hidden className="text-ds-faint h-4 w-4" />}
      {...props}
    />
  );
}

export function TextAreaField({
  label,
  labelRight,
  hint,
  well,
  value,
  onChange,
  rows = 4,
  className,
  ...rest
}: Omit<React.ComponentProps<"textarea">, "value" | "onChange" | "className"> & {
  label: string;
  labelRight?: React.ReactNode;
  hint?: React.ReactNode;
  well?: boolean;
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <FieldWell label={label} labelRight={labelRight} hint={hint} well={well} className={className}>
      <Textarea {...rest} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </FieldWell>
  );
}

/** A text area as a bare table cell (MESITA-7421): as tall as its text.
 *  `ariaLabel` names the row and column for a screen reader. */
export function TextAreaCell({
  ariaLabel,
  invalid = false,
  value,
  onChange,
  disabled,
  lang,
}: {
  ariaLabel: string;
  invalid?: boolean;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  lang?: string;
}) {
  return (
    <Textarea
      fit
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      lang={lang}
      rows={1}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** A native <select> (the iOS picker), in the field look. */
export function SelectField({
  label,
  hint,
  well,
  value,
  onChange,
  className,
  children,
  ...rest
}: Omit<React.ComponentProps<"select">, "value" | "onChange" | "className"> & {
  label?: string;
  hint?: React.ReactNode;
  well?: boolean;
  value: string;
  onChange: (v: string) => void;
  className?: string;
  children: React.ReactNode;
}) {
  const field = (
    <span className={cn("relative block", !label && className)}>
      <select
        {...rest}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(INPUT_FRAME_CLASS, "w-full appearance-none pr-10 pl-ds-lg")}
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="text-ds-faint pointer-events-none absolute top-1/2 right-ds-md h-4 w-4 -translate-y-1/2" />
    </span>
  );
  if (!label) return field;
  return (
    <FieldWell label={label} hint={hint} well={well} className={className}>
      {field}
    </FieldWell>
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
 * A decimal draft in the form `numberDraftAllowed` reads. A comma grouping
 * thousands ("1,000", "12,500.5") is dropped; any other first comma is a
 * decimal comma ("0,5" is 0.5). A first group starting with 0 never groups
 * thousands, so "0,500" is 0.5.
 */
export function normalizeDecimalDraft(raw: string): string {
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(raw)) return raw.replace(/,/g, "");
  return raw.replace(",", ".");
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
  const body = opts.decimals ? normalizeDecimalDraft(raw.trim()) : raw.trim();
  if (!numberDraftAllowed(body, opts.decimals, opts.min)) return null;
  if (body === "" || body === "-" || body === "." || body === "-." || body.endsWith(".")) return null;
  const n = Number(body);
  if (!Number.isFinite(n)) return null;
  const rounded = opts.decimals ? Math.round(n * 100) / 100 : Math.round(n);
  if (!opts.clamp && (rounded < opts.min || rounded > opts.max)) return null;
  return Math.max(opts.min, Math.min(opts.max, rounded));
}

/** A bounded number, typed as text (MESITA-2733), in a config well with its range. */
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
  well = true,
}: {
  icon?: React.ReactNode;
  label: string;
  value: number;
  min: number;
  max: number;
  decimals?: boolean;
  onChange: (v: number) => void;
  disabled: boolean;
  /** One line under the input: what moving the number does. */
  hint?: React.ReactNode;
  well?: boolean;
}) {
  // Text, not type=number: the spinner steps by 0.25, and a controlled
  // number snaps "0." and a cleared field back to the minimum, so a value
  // like 0.5 cannot be typed (MESITA-2733).
  const [draft, setDraft] = useState<string | null>(null);
  const fractional = !!decimals;
  const shown = draft ?? String(value);
  // The input's name is the label alone; the range and the hint describe it.
  const id = useId();
  const rangeId = `${id}-range`;
  const hintId = `${id}-hint`;

  function apply(raw: string, clamp: boolean) {
    const next = commitNumberDraft(raw, { decimals: fractional, min, max, clamp });
    if (next != null && next !== value) onChange(next);
  }

  return (
    <FieldWell
      as="div"
      label={<label htmlFor={id}>{label}</label>}
      icon={icon}
      hint={hint}
      hintId={hintId}
      well={well}
      labelRight={
        <span id={rangeId} className="text-ds-muted text-ds-footnote shrink-0 tabular-nums">
          {min}–{max}
        </span>
      }
    >
      <Input
        id={id}
        aria-describedby={hint ? `${rangeId} ${hintId}` : rangeId}
        type="text"
        inputMode={fractional ? "decimal" : "numeric"}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        value={shown}
        disabled={disabled}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const next = e.target.value;
          if (!numberDraftAllowed(fractional ? normalizeDecimalDraft(next) : next, fractional, min)) return;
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
        className="text-right tabular-nums"
      />
    </FieldWell>
  );
}

/** NumberField's bounded number as a bare table cell (MESITA-4463): no
 *  label row and no well, so a config table can hold one per cell. The
 *  column header carries the visible label and range; `ariaLabel` names the
 *  row and column for a screen reader. Same typing, clamping and Enter-to-
 *  commit as NumberField. */
export function NumberCell({
  ariaLabel,
  value,
  min,
  max,
  decimals,
  onChange,
  disabled,
  className,
}: {
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  decimals?: boolean;
  onChange: (v: number) => void;
  disabled: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const fractional = !!decimals;
  const shown = draft ?? String(value);

  function apply(raw: string, clamp: boolean) {
    const next = commitNumberDraft(raw, { decimals: fractional, min, max, clamp });
    if (next != null && next !== value) onChange(next);
  }

  return (
    <Input
      type="text"
      inputMode={fractional ? "decimal" : "numeric"}
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="done"
      aria-label={`${ariaLabel} (${min}–${max})`}
      value={shown}
      disabled={disabled}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const next = e.target.value;
        if (!numberDraftAllowed(fractional ? normalizeDecimalDraft(next) : next, fractional, min)) return;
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
      className={cn("w-24 min-w-20 text-right tabular-nums", className)}
    />
  );
}

/** A labelled read-only value. `auto` marks an Enricher-owned value. */
export function ReadField({
  label,
  icon,
  auto,
  boxed,
  labelRight,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  auto?: boolean;
  /** Draw the value like a disabled field, flush with editable fields beside it. */
  boxed?: boolean;
  labelRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-ds-sm">
      <span className="flex min-h-4 items-center justify-between gap-ds-sm">
        <span
          className={
            boxed
              ? "text-ds-muted text-ds-footnote flex items-center gap-ds-xs font-semibold"
              : "text-ds-muted text-ds-eyebrow flex items-center gap-ds-xs font-semibold uppercase"
          }
        >
          {icon}
          {label}
          {auto ? (
            <span className="text-ds-muted text-ds-caption-2 inline-flex items-center gap-0.5 font-normal tracking-normal normal-case">
              <Lock aria-hidden className="h-3 w-3" />
              auto
            </span>
          ) : null}
        </span>
        {labelRight}
      </span>
      <div
        className={
          boxed
            ? "border-ds-border bg-ds-fill text-ds-body flex min-h-12 min-w-0 items-center rounded-ds-md border px-ds-lg"
            : "text-ds-subhead flex min-h-9 items-center"
        }
      >
        {children}
      </div>
    </div>
  );
}

