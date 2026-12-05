import { PageContainer, PageHeader } from "@/components/admin-ui";
import { ManageDatabaseClient } from "./ManageDatabaseClient";

export default function ManageDatabasePage() {
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Database"
        description="Actions on the whole live backend. Super-admins only."
      />
      <ManageDatabaseClient />
    </PageContainer>
  );
}
