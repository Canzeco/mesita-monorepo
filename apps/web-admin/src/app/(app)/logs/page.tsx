import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { getActivitySummary } from "@/lib/activity-summary";
import { getReservationsConfig } from "../reservations-config/actions";
import { listGoogleIds, listLogs } from "./actions";
import { GoogleIdsCard } from "./GoogleIdsCard";
import { LogsClient } from "./LogsClient";
import { NeedsAttentionCard } from "./NeedsAttentionCard";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

// LOGS: what happened. Reservations that need a human (MESITA-4293: logs live
// here, never on a settings page), Google IDs that broke, then the feed.
// Sales and refunds are Activity › Tickets (MESITA-7364).
export default async function LogsPage() {
  // A failed read is shown, not hidden (MESITA-4142).
  const [initialLogs, initialSummary, reservations, googleIds] = await Promise.all([
    listLogs(),
    getActivitySummary(),
    getReservationsConfig(),
    listGoogleIds(),
  ]);
  return (
    <ConfigPageLayout title="Logs" description="What happened: what needs a person, then the activity feed.">
      <NeedsAttentionCard
        rows={reservations.ok ? reservations.needsAttention : []}
        error={reservations.ok ? reservations.needsAttentionError : reservations.error}
        more={reservations.ok ? reservations.needsAttentionMore : false}
        cap={reservations.ok ? reservations.needsAttentionCap : null}
      />
      <GoogleIdsCard result={googleIds} />
      <LogsClient initialLogs={initialLogs} initialSummary={initialSummary} />
      <FaqCard folded items={PAGE_FAQS.logs} />
    </ConfigPageLayout>
  );
}
