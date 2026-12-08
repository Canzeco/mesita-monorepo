"use client";

import { PhoneOff } from "lucide-react";
import { SectionCard, SwitchRow } from "@/components/admin-ui";
import type { ReservationsConfig } from "./catalog";

// MESITA-6303: the kill switch, back on the page (it had no control since
// MESITA-2122). call-launch.ts parks every outbound call while it is on and
// the minute cron dials them once it is off; the inbound line still answers.
// Every call also ends at 6 minutes or after 30 s of silence (settings.ts).
export function StopCard({
  cfg,
  pending,
  patch,
}: {
  cfg: ReservationsConfig;
  pending: boolean;
  patch: (next: Partial<ReservationsConfig>) => void;
}) {
  const stopped = cfg.limits.killSwitch;
  return (
    <SectionCard
      icon={<PhoneOff />}
      title="Calls"
      subtitle="Every call ends at 6 minutes, or after 30 seconds of silence."
    >
      <div className="mt-5">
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
    </SectionCard>
  );
}
