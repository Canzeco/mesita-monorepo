import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { listCreditLines } from "./actions";
import { CreditLinesClient } from "./CreditLinesClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// REVISIONS › APPROVALS (MESITA-5409, MESITA-7407). Requests first: what owners
// ask for, then what is live, then History. "All places" lists every place with
// a Stripe account and its limit.
export const dynamic = "force-dynamic";

export default async function CreditLinesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [res, { tab }] = await Promise.all([listCreditLines(), searchParams]);
  return (
    <ConfigPageLayout
        title="Approvals"
        description="Places ask here for the most prepaid balance their guests can hold at once. Approve a request and it goes live as soon as the place's Stripe account takes payments."
    >
      <CreditLinesClient initial={res.ok ? res : null} loadError={res.ok ? null : res.error} initialTab={tab === "all" || tab === "closures" ? tab : "requests"} />
      <FaqCard folded items={PAGE_FAQS.commerce} />
    </ConfigPageLayout>
  );
}
