import { ConfigPageLayout } from "@/components/admin-ui";
import { listReports } from "./actions";
import { ReportsClient } from "./ReportsClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// REVISIONS › REPORTS (MESITA-7148): the one page where what consumers and
// places report arrives, as one list (MESITA-7449).
export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const res = await listReports();
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.reports} title="Reports" description="What consumers and places tell Mesita, newest first.">
      <ReportsClient initial={res} />
    </ConfigPageLayout>
  );
}
