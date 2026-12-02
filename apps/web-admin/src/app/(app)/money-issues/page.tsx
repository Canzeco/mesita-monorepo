import { PageContainer, PageHeader } from "@/components/admin-ui";
import { listMoneyIssues } from "./actions";
import { MoneyIssuesClient } from "./MoneyIssuesClient";

export const dynamic = "force-dynamic";

export default async function MoneyIssuesPage() {
  const res = await listMoneyIssues();
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Money issues" description="Payments that got stuck or failed, and what the nightly money check found. Fix them here, never in the database." />
      <MoneyIssuesClient initial={res.ok ? res : null} loadError={res.ok ? null : res.error} />
    </PageContainer>
  );
}
