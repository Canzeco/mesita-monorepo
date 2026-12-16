"use client";

import { useState } from "react";
import { PhoneCall } from "lucide-react";
import { SectionCard, TextField } from "@/components/admin-ui";
import {
  RETRY_BOUNDS,
  type ReservationsConfig,
  type RetryKey,
  retryDraftNumber,
  retryError,
} from "./catalog";

// MESITA-5563, MESITA-7159: the retry protocol's numbers
// (supabase/functions/_shared/reservations/reservation-retry.ts).
export function RetriesCard({
  cfg,
  pending,
  patch,
}: {
  cfg: ReservationsConfig;
  pending: boolean;
  patch: (next: Partial<ReservationsConfig>) => void;
}) {
  const set = (key: RetryKey) => (value: number) =>
    patch({ retry: { ...cfg.retry, [key]: value } });
  return (
    <SectionCard
      icon={<PhoneCall />}
      title="Retries"
      subtitle="When nobody answers, the agent calls again. A closed place is called once now, and then only after it opens."
    >
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <RetryField
          name="maxAttempts"
          label="Calls per reservation"
          value={cfg.retry.maxAttempts}
          disabled={pending}
          onChange={set("maxAttempts")}
          unit="calls"
          reason="The most one booking gets, when the place is closed at the first call. A place that is open gets one fewer."
        />
        <RetryField
          name="betweenMinutes"
          label="Minutes between calls"
          value={cfg.retry.betweenMinutes}
          disabled={pending}
          onChange={set("betweenMinutes")}
          unit="min"
          reason="How long it waits after a call nobody answered."
        />
        <RetryField
          name="afterOpeningMinutes"
          label="Minutes after opening"
          value={cfg.retry.afterOpeningMinutes}
          disabled={pending}
          onChange={set("afterOpeningMinutes")}
          unit="min"
          reason="A closed place is called again this long after it opens."
        />
        <RetryField
          name="expireBeforeMinutes"
          label="Give up · minutes before the table"
          value={cfg.retry.expireBeforeMinutes}
          disabled={pending}
          onChange={set("expireBeforeMinutes")}
          unit="min"
          reason="After two calls, the agent stops this long before the table and the guest is told."
        />
      </div>
    </SectionCard>
  );
}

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
  reason,
}: {
  name: RetryKey;
  label: string;
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
  /** The number's unit, read beside its range: "1–10 calls". */
  unit: string;
  reason: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const bounds = RETRY_BOUNDS[name];
  const error = retryError(name, value);
  return (
    <TextField
      well
      label={label}
      labelRight={
        <span className="text-muted-foreground type-meta shrink-0 tabular-nums">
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
      hint={
        error ? (
          <span className="text-warning">{error}</span>
        ) : (
          <span className="min-w-0 break-words">{reason}</span>
        )
      }
    />
  );
}
