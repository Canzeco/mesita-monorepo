import { Button, PageContainer, PageHeader } from "@/components/admin-ui";
import { listPartners } from "./actions";
import { PartnersClient } from "./PartnersClient";

// PEOPLE › REFERRALS (MESITA-5755; Pato, 2026-12-04, Genesis I5, point 20):
// every partner, each code with its status and expiry, what was bought with
// it and what the partner earned, and the switch that turns a code off. Reads
// admin-partners-list and writes admin-partner-code-deactivate (MESITA-5726).
export const dynamic = "force-dynamic";

export default async function PartnersPage() {
  const res = await listPartners();
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Referrals"
        description="Everyone who shares a code: whether they can be paid, each code with its status and expiry, what was bought with it and where each commission stands. Deactivate turns a code off for good."
        right={
          <Button href="/payouts/referrals" tone="secondary" size="sm">
            Pay them
          </Button>
        }
      />
      <PartnersClient
        initial={res.ok ? { test_mode: res.test_mode, partners: res.partners } : null}
        loadError={res.ok ? null : res.error}
      />
    </PageContainer>
  );
}
