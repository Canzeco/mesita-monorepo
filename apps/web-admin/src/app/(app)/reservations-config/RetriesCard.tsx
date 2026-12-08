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

// MESITA-5563: the retry protocol's two numbers. The schedule itself is fixed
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
      subtitle="When the place does not answer, the agent calls again: 5 minutes later, then 30 minutes after the place opens, then every 30 minutes while it is open."
    >
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <RetryField
          name="maxAttempts"
          label="Calls per reservation"
          value={cfg.retry.maxAttempts}
          disabled={pending}
          onChange={set("maxAttempts")}
          unit="calls"
          reason="The most calls one booking gets, the first one included. Then it stops trying."
        />
        <RetryField
          name="expireBeforeMinutes"
          label="Give up · minutes before the table"
          value={cfg.retry.expireBeforeMinutes}
          disabled={pending}
          onChange={set("expireBeforeMinutes")}
          unit="min"
          reason="If the place has not confirmed this long before the table, the agent stops, the booking ends as Expired and the guest is told."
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
function RetryField({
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
  /** The number's unit, read beside its range: "1–20 calls". */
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
