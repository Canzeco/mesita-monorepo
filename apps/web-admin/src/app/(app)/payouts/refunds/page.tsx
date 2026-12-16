import { PageContainer, PageHeader } from "@/components/admin-ui";
import { getPayouts } from "../actions";
import { PayoutsClient } from "../PayoutsClient";

// PAYOUTS › REFUNDS (MESITA-7133): pays the guests of a restaurant whose
// Commerce account ended, from what that restaurant paid Mesita.
export const dynamic = "force-dynamic";
// Paying several rows is several calls to Stripe each.
export const maxDuration = 300;

export default async function RefundPayoutsPage() {
  const res = await getPayouts("refunds");
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Refund payouts" description="Credit locked when a restaurant's Commerce account ended, paid to each guest's bank account." />
      <PayoutsClient page="refunds" initial={res.ok ? res.data : null} loadError={res.ok ? null : res.error} />
    </PageContainer>
  );
}
