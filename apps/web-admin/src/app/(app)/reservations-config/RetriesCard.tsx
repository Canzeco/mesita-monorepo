"use client";

import { PhoneCall } from "lucide-react";
import { NumberField, SectionCard } from "@/components/admin-ui";
import { KnobState } from "@/components/admin-ui/config";
import { RETRY_BOUNDS, type ReservationsConfig } from "./catalog";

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
  return (
    <SectionCard
      icon={<PhoneCall />}
      title="Retries"
      subtitle="A call now, one 5 minutes later, one 30 minutes after the place opens, then every 30 minutes while it is open."
    >
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <NumberField
          label="Calls per reservation"
          value={cfg.retry.maxAttempts}
          min={RETRY_BOUNDS.maxAttempts.min}
          max={RETRY_BOUNDS.maxAttempts.max}
          disabled={pending}
          onChange={(maxAttempts) =>
            patch({ retry: { ...cfg.retry, maxAttempts } })
          }
          hint={
            <KnobState
              kind="enforced"
              reason="internal-reservation-call-place stops after this many"
            />
          }
        />
        <NumberField
          label="Give up · minutes before the table"
          value={cfg.retry.expireBeforeMinutes}
          min={RETRY_BOUNDS.expireBeforeMinutes.min}
          max={RETRY_BOUNDS.expireBeforeMinutes.max}
          disabled={pending}
          onChange={(expireBeforeMinutes) =>
            patch({ retry: { ...cfg.retry, expireBeforeMinutes } })
          }
          hint={
            <KnobState
              kind="enforced"
              reason="cron-reservations-retry ends it as Expired and tells the guest"
            />
          }
        />
      </div>
    </SectionCard>
  );
}
