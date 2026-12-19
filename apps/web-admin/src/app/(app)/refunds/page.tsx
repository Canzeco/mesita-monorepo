import { ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { getPayouts } from "./actions";
import { RefundsClient } from "./RefundsClient";

export const dynamic = "force-dynamic";
// One press of Pay is several calls to Stripe.
export const maxDuration = 300;

// REVISIONS › REFUNDS (MESITA-7133; its own page since MESITA-7449, a tab of
// Issues before). An item is here to pay once its place paid its whole debt and
// the consumer added a bank account. A place's own payment needs nobody.
export default async function RefundsPage() {
  const res = await getPayouts("refunds");
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.refunds} title="Refunds" description="What Mesita has to pay consumers whose place closed its account.">
      <RefundsClient initial={res.ok ? res.data : null} loadError={res.ok ? null : res.error} />
    </ConfigPageLayout>
  );
}
