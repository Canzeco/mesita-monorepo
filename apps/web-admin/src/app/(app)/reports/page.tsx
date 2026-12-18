import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { listReports } from "./actions";
import { ReportsClient } from "./ReportsClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// PEOPLE › REPORTS (MESITA-7148; Pato, 2026-12-16): the one page where what
// guests and places report arrives, each with its category, until staff
// answer it. Reports, not logs: every row waits for someone.
export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const res = await listReports(null, "open");
  return (
    <ConfigPageLayout title="Reports" description="What guests and places tell Mesita, newest first. Look into each one, then resolve it with a note.">
      <ReportsClient initial={res} />
      <FaqCard folded items={PAGE_FAQS.reports} />
    </ConfigPageLayout>
  );
}
