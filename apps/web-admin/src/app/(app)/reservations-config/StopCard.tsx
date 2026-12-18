"use client";

import { INSET_CLASS } from "@/components/admin-ui/classes";
import Link from "next/link";
import { PhoneOff } from "lucide-react";
import { SectionCard, SwitchRow } from "@/components/admin-ui";
import type { ReservationsConfig } from "./catalog";
import { RetryField } from "./RetriesCard";

// MESITA-6303: the kill switch, back on the page (it had no control since
// MESITA-2122). call-launch.ts parks every outbound call while it is on and
// the minute cron dials them once it is off; the inbound line still answers.
// Every call also ends after 30 s of silence (settings.ts) and at the
// longest-call number (MESITA-7159), which each call Mesita places carries; a
// call a place makes to Mesita ends at the agents' own 5 minutes.
//
// MESITA-6305: the inbound line is capped per caller number per day. The
// number is a limit (app_limits `inbound_calls_per_caller_day`, read from
// admin-limits-list), so it is edited where every limit is, Limits, and this
// card says it as it holds.

/** The inbound cap as the server holds it; null when it could not be read. */
export type InboundCap = { max: number | null; enabled: boolean | null };

function inboundLine(cap: InboundCap | null): { text: string; warn: boolean } {
  if (!cap) return { text: "Couldn't read the daily cap on calls to Mesita's line.", warn: true };
  if (cap.max === null) return { text: "The daily cap on calls to Mesita's line is not set up yet: nobody is refused.", warn: true };
  if (cap.enabled === false) return { text: "Off: one number can call Mesita's line any number of times a day.", warn: true };
  return {
    text: `Inbound is capped: ${cap.max} ${cap.max === 1 ? "call" : "calls"} a day per caller number, counted in the caller's day. Over it, the agent says one line and hangs up.`,
    warn: false,
  };
}

export function StopCard({
  cfg,
  pending,
  patch,
  inboundCap,
}: {
  cfg: ReservationsConfig;
  pending: boolean;
  patch: (next: Partial<ReservationsConfig>) => void;
  inboundCap: InboundCap | null;
}) {
  const inbound = inboundLine(inboundCap);
  const stopped = cfg.limits.killSwitch;
  return (
    <SectionCard
      icon={<PhoneOff />}
      title="Calls"
      subtitle="Every call ends after 30 seconds of silence, or at its longest."
    >
      <div>
        <SwitchRow
          label="Stop outbound reservation calls"
          hint={
            stopped ? (
              <span className="text-warning font-medium">
                No calls to places or guests: they wait and go out when you turn
                this off. People who call Mesita still reach the agent.
              </span>
            ) : (
              "Holds every call Mesita makes. People who call Mesita still reach the agent."
            )
          }
          checked={stopped}
          pending={pending}
          onCheckedChange={(killSwitch) =>
            patch({ limits: { ...cfg.limits, killSwitch } })
          }
        />
      </div>
      <div className="mt-3">
        <RetryField
          name="maxCallMinutes"
          label="Longest call"
          value={cfg.retry.maxCallMinutes}
          disabled={pending}
          onChange={(maxCallMinutes) =>
            patch({ retry: { ...cfg.retry, maxCallMinutes } })
          }
          unit="min"
          reason="A call Mesita makes ends here. A call from a place always ends at 5 minutes."
        />
      </div>
      <div
        className={`${INSET_CLASS} mt-3 flex min-w-0 flex-col gap-1`}
        data-inbound-cap
      >
        <span className="text-sm font-medium">Calls to Mesita&rsquo;s line</span>
        <span
          className={
            inbound.warn
              ? "text-warning type-meta font-medium"
              : "text-muted-foreground type-meta"
          }
        >
          {inbound.text}{" "}
          <Link href="/security" className="underline underline-offset-2">
            Change it in Limits
          </Link>
        </span>
      </div>
    </SectionCard>
  );
}
