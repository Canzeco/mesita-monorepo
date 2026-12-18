import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { getActivitySummary } from "@/lib/activity-summary";
import { listLogs } from "./actions";
import { LogsClient } from "./LogsClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

// LOGS: the raw feed. Off the rail for now (Pato, 2026-12-18, MESITA-7412:
// "I would say remove logs for the moment"); the page stays at /logs. What
// needs a person is on Revisions › Issues.
export default async function LogsPage() {
  const [initialLogs, initialSummary] = await Promise.all([listLogs(), getActivitySummary()]);
  return (
    <ConfigPageLayout title="Logs" description="The raw feed of what happened.">
      <LogsClient initialLogs={initialLogs} initialSummary={initialSummary} />
      <FaqCard folded items={PAGE_FAQS.logs} />
    </ConfigPageLayout>
  );
}
