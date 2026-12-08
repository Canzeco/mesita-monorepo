import { Suspense } from "react";
import { ConfigPageLayout, Spinner } from "@/components/admin-ui";
import { getReservationsConfig } from "./actions";
import { CallCostCard, CallCostShell } from "./CallCostCard";
import { ReservationsConfigClient } from "./ReservationsConfigClient";
import { DEFAULT_CONFIG } from "./catalog";

// Reservations — Calls (the stop switch, MESITA-6303), Testing, Retries, then
// Call cost (MESITA-4043), which streams in on its own. MESITA-2122 cut the
// old Calls card (caps, reminder, enrich override) and the fleet strip; those
// knobs live on in the stored row.
export const dynamic = "force-dynamic";

export default async function ReservationsConfigPage() {
  const res = await getReservationsConfig();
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
      >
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
