import { Suspense } from "react";
import { ConfigPageLayout, Spinner } from "@/components/admin-ui";
import { listLimits } from "../security/actions";
import { getReservationsConfig } from "./actions";
import { CallCostCard, CallCostShell } from "./CallCostCard";
import { ReservationsConfigClient } from "./ReservationsConfigClient";
import { DEFAULT_CONFIG } from "./catalog";
import { RulesCard } from "./RulesCard";

// Reservations — Calls (the stop switch and the longest call), Testing, Retries, then
// Call cost (MESITA-4043), which streams in on its own. MESITA-2122 cut the
// old Calls card (caps, reminder, enrich override) and the fleet strip; those
// knobs live on in the stored row.
export const dynamic = "force-dynamic";

export default async function ReservationsConfigPage() {
  const [res, limits] = await Promise.all([getReservationsConfig(), listLimits()]);
  // MESITA-6305: the Calls card says the inbound cap as Limits holds it.
  const inbound = limits.ok
    ? limits.limits.find((l) => l.key === "inbound_calls_per_caller_day")
    : undefined;
  const monthly = limits.ok ? limits.limits.find((l) => l.key === "reservations_per_guest_month") : undefined;
  return (
    <ConfigPageLayout
      title="Reservations"
      description="Mesita's voice agent books tables by phone. Keep it on the test number until a real run."
    >
      {/* The client renders the FAQs last, after Call cost: its Give up
          sentence reads the config as saved (MESITA-5641). */}
      <ReservationsConfigClient
        initialConfig={res.ok ? res.config : DEFAULT_CONFIG}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
        inboundCap={inbound ? { max: inbound.max, enabled: inbound.enabled } : null}
      >
        {res.ok && res.rules ? (
          <RulesCard
            rules={res.rules}
            placeCallsPerPlacePerDay={res.config.limits.placeCallsPerPlacePerDay}
            monthly={monthly && monthly.max !== null ? { max: monthly.max, enabled: monthly.enabled === true } : null}
          />
        ) : null}
        <Suspense
          fallback={
            // Bones while ElevenLabs is read, the kit's loading form.
            <CallCostShell>
              <div className="mt-2">
                <Spinner label="Reading ElevenLabs" />
              </div>
            </CallCostShell>
          }
        >
          <CallCostCard />
        </Suspense>
      </ReservationsConfigClient>
    </ConfigPageLayout>
  );
}
