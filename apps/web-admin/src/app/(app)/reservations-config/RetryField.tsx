"use client";

import { useState } from "react";
import { TextField } from "@/components/admin-ui";
import { RETRY_BOUNDS, type RetryKey, retryDraftNumber, retryError } from "./catalog";

/**
 * One retry number, typed as text. A number outside its range stays as typed
 * and the field says why it cannot be saved (MESITA-5641); the page holds
 * Save until it is in range. Nothing is clamped: a clamp would save a number
 * nobody typed.
 */
export function RetryField({
  name,
  label,
  value,
  disabled,
  onChange,
  unit,
}: {
  name: RetryKey;
  label: string;
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
  /** The number's unit, read beside its range: "1–10 calls". */
  unit: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const bounds = RETRY_BOUNDS[name];
  const error = retryError(name, value);
  return (
    <TextField
      well
      label={label}
      labelRight={
        <span className="text-ds-muted text-ds-caption-2 shrink-0 tabular-nums">
          {bounds.min}–{bounds.max} {unit}
        </span>
      }
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="done"
      value={draft ?? String(value)}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(raw) => {
        if (raw !== "" && retryDraftNumber(raw) === null) return;
        setDraft(raw);
        const next = retryDraftNumber(raw);
        if (next !== null && next !== value) onChange(next);
      }}
      // An empty field left behind shows the number it still holds.
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      hint={error ? <span className="text-ds-status-amber-ink">{error}</span> : undefined}
    />
  );
}
