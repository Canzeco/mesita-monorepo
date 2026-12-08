"use client";

import { FlaskConical } from "lucide-react";
import {
  Chip,
  ChoicePill,
  SectionCard,
  SwitchRow,
  TextField,
} from "@/components/admin-ui";
import {
  type CallMode,
  callMode,
  type ReservationsConfig,
  withCallMode,
} from "./catalog";

// MESITA-4149: three call modes. Consultants test on their own phones, so the
// guest's-phone mode rings whoever made the reservation, with no number in the
// console.
const MODES: Array<[CallMode, string]> = [
  ["number", "Test number"],
  ["guest", "Guest's phone"],
  ["production", "Production"],
];

const MODE_HINT: Record<CallMode, string> = {
  number:
    "The agent calls the test number below instead of the place. No place is ever called.",
  guest:
    "The agent calls the guest who booked instead of the place, so you can test from your own phone. No place is ever called.",
  production: "Live: the agent calls the real place for every booking.",
};

/**
 * What the saved config does right now, in the card's header: test mode
 * reads amber at a glance, Production reads live. It shows the SAVED config,
 * never the unsaved pills, so the chip never claims a mode nobody saved.
 * The card shows no chip when the config did not load.
 */
function LiveState({ live }: { live: ReservationsConfig }) {
  const mode = callMode(live.testCall);
  return (
    <>
      {mode === "production" ? (
        <Chip tone="success" dot>
          Calling places
        </Chip>
      ) : (
        <Chip tone="warning">
          Test mode · {mode === "number" ? "test number" : "guest's phone"}
        </Chip>
      )}
      {live.unlimitedReservations ? (
        <Chip tone="warning">No monthly cap</Chip>
      ) : null}
    </>
  );
}

export function TestingCard({
  cfg,
  live,
  pending,
  testInvalid,
  patch,
}: {
  cfg: ReservationsConfig;
  /** The config as saved; null when it did not load. */
  live: ReservationsConfig | null;
  pending: boolean;
  testInvalid: boolean;
  patch: (next: Partial<ReservationsConfig>) => void;
}) {
  const mode = callMode(cfg.testCall);
  return (
    <SectionCard
      icon={<FlaskConical />}
      title="Testing"
      subtitle="Who the agent phones when a guest books, and whether guests have a monthly limit. Keep a test mode until you go live."
      right={live ? <LiveState live={live} /> : undefined}
    >
      <div className="border-border bg-background mt-5 rounded-xl border p-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-medium">Who the agent calls</span>
          <span
            className={
              mode === "production"
                ? "text-warning type-meta font-medium"
                : "text-muted-foreground type-meta"
            }
          >
            {MODE_HINT[mode]}
          </span>
        </div>
        <div
          className="mt-3 flex flex-wrap gap-2"
          role="group"
          aria-label="Who the agent calls"
        >
          {MODES.map(([m, label]) => (
            <ChoicePill
              key={m}
              active={mode === m}
              disabled={pending}
              onClick={() => patch({ testCall: withCallMode(cfg.testCall, m) })}
            >
              {label}
            </ChoicePill>
          ))}
        </div>
        {mode === "number" ? (
          <TextField
            className="mt-4"
            label="Test number"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+524445499597"
            value={cfg.testCall.number}
            disabled={pending}
            aria-invalid={testInvalid || undefined}
            onChange={(number) =>
              patch({ testCall: { ...cfg.testCall, number } })
            }
            hint={
              testInvalid ? (
                <span className="text-warning">
                  Needs E.164 — a leading + and country code.
                </span>
              ) : undefined
            }
          />
        ) : null}
      </div>

      <div className="mt-3">
        <SwitchRow
          label="Ignore the monthly cap"
          hint={
            cfg.unlimitedReservations ? (
              <span className="text-warning font-medium">
                On: no guest has a monthly limit, and in Production every
                booking is a paid call.
              </span>
            ) : (
              "Off: each guest can book a set number of tables a month, set by their plan. Bookings made in a test mode never count."
            )
          }
          checked={cfg.unlimitedReservations}
          pending={pending}
          onCheckedChange={(unlimitedReservations) =>
            patch({ unlimitedReservations })
          }
        />
      </div>
    </SectionCard>
  );
}
