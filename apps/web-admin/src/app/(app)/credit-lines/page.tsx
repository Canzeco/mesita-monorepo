import { ConfigPageLayout } from "@/components/admin-ui";
import { listCreditLines } from "./actions";
import { CreditLinesClient } from "./CreditLinesClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// REVISIONS › APPROVALS (MESITA-5409, MESITA-7407). Requests first: what owners
// ask for, each with its state. "All places" lists every place with
// a Stripe account and its limit.
export const dynamic = "force-dynamic";

export default async function CreditLinesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [res, { tab }] = await Promise.all([listCreditLines(), searchParams]);
  return (
    <ConfigPageLayout
      faqs={res.ok && res.special ? [...PAGE_FAQS.commerce, ...PAGE_FAQS.commerceSpecial] : PAGE_FAQS.commerce}
      title="Approvals"
      description="Places that ask for a balance limit."
    >
      <CreditLinesClient initial={res.ok ? res : null} loadError={res.ok ? null : res.error} initialTab={tab === "all" || tab === "closures" || tab === "signals" ? tab : "requests"} />
    </ConfigPageLayout>
  );
}
