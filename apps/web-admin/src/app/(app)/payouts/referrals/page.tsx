import { Button, PageContainer, PageHeader } from "@/components/admin-ui";
import { getPayouts } from "../actions";
import { PayoutsClient } from "../PayoutsClient";

// PAYOUTS › REFERRALS (MESITA-7133): pays the people who share a code, one row
// per person and currency. Who they are and their codes: People › Referrals.
export const dynamic = "force-dynamic";
// Paying several rows is several calls to Stripe each.
export const maxDuration = 300;

export default async function ReferralPayoutsPage() {
  const res = await getPayouts("referrals");
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Referral payouts"
        description="What people earned with their codes, paid to their bank account."
        right={
          <Button href="/partners" tone="secondary" size="sm">
            People and codes
          </Button>
        }
      />
      <PayoutsClient page="referrals" initial={res.ok ? res.data : null} loadError={res.ok ? null : res.error} />
    </PageContainer>
  );
}
