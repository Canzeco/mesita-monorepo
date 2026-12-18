import { ConfigPageLayout } from "@/components/admin-ui";
import { getPurgeStatus } from "./actions";
import { ManageDatabaseClient } from "./ManageDatabaseClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function ManageDatabasePage() {
  // A purge a reload interrupted is offered again as "Finish clearing files"
  // (MESITA-6015). A failed read starts as a fresh card: the server's own
  // guards still stand behind a full reset.
  const purge = await getPurgeStatus();
  return (
    <ConfigPageLayout
        faqs={PAGE_FAQS.database}
        title="Database"
        description="Actions on the whole live backend. Super-admins only."
    >
      <ManageDatabaseClient purge={purge.ok ? purge.status : null} />
    </ConfigPageLayout>
  );
}
