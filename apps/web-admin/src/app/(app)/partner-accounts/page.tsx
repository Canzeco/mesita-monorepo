import { Chip, ConfigPageLayout } from "@/components/admin-ui";
import { listPartners } from "./actions";
import { PartnerAccountsClient } from "./PartnerAccountsClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function PartnerAccountsPage() {
  const res = await listPartners();
  return (
    <ConfigPageLayout
      faqs={PAGE_FAQS.partnerAccounts}
      title="Partner Accounts"
      description="Where each place stands with its prepayments."
      right={res.ok && res.testMode ? <Chip tone="warning">Stripe test mode</Chip> : undefined}
    >
      <PartnerAccountsClient partners={res.ok ? res.partners : []} loadError={res.ok ? null : `Couldn't load the Partner accounts: ${res.error}`} />
    </ConfigPageLayout>
  );
}
