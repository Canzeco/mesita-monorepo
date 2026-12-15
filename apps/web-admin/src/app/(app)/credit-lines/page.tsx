import { PageContainer, PageHeader } from "@/components/admin-ui";
import { listCreditLines } from "./actions";
import { CreditLinesClient } from "./CreditLinesClient";

// PLACES › CREDIT LINES (MESITA-5409, Pato 2026-12-01). A place's limit is
// the sum of the credit lines it signed and Mesita approved. Pending first,
// then live and History; "All places" lists every place with a Stripe
// account and its limit (it replaces Offers › Credits Limit).
export const dynamic = "force-dynamic";

export default async function CreditLinesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [res, { tab }] = await Promise.all([listCreditLines(), searchParams]);
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Credit Lines"
        description="A place's limit is the sum of the credit lines it signed and you approved. Approve is live at once. Lines fill oldest first."
      />
      <CreditLinesClient initial={res.ok ? res : null} loadError={res.ok ? null : res.error} initialTab={tab === "all" || tab === "closures" ? tab : "lines"} />
    </PageContainer>
  );
}
