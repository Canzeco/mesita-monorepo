import { PageContainer, PageHeader } from "@/components/admin-ui";
import { listReports } from "./actions";
import { ReportsClient } from "./ReportsClient";

// PEOPLE › REPORTS (MESITA-7148; Pato, 2026-12-16): the one page where what
// guests and places report arrives, each with its category, until staff
// answer it. Reports, not logs: every row waits for someone.
export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const res = await listReports(null, "open");
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Reports" description="What guests and places tell Mesita, newest first. Look into each one, then resolve it with a note." />
      <ReportsClient initial={res} />
    </PageContainer>
  );
}
