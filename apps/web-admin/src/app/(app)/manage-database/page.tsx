import { PageContainer, PageHeader } from "@/components/admin-ui";
import { getPurgeStatus } from "./actions";
import { ManageDatabaseClient } from "./ManageDatabaseClient";

export const dynamic = "force-dynamic";

export default async function ManageDatabasePage() {
  // A purge a reload interrupted is offered again as "Finish clearing files"
  // (MESITA-6015). A failed read starts as a fresh card: the server's own
  // guards still stand behind a full reset.
  const purge = await getPurgeStatus();
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Database"
        description="Actions on the whole live backend. Super-admins only."
      />
      <ManageDatabaseClient purge={purge.ok ? purge.status : null} />
    </PageContainer>
  );
}
