"use client";

import { INSET_CLASS } from "@/components/admin-ui/classes";
import { FlaskConical } from "lucide-react";
import {
  Chip,
  ChoicePill,
  SectionCard,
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
      right={live ? <LiveState live={live} /> : undefined}
    >
      <div className={`${INSET_CLASS} mt-5`}>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-medium">Who the agent calls</span>
          {mode === "production" ? (
            <span className="text-warning type-meta font-medium">Live: the agent calls the real place for every booking.</span>
          ) : null}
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
        {mode !== "production" ? (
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
    </SectionCard>
  );
}
