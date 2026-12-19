import { ConfigPageLayout, Notice } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listStripeEntries } from "./actions";
import { EntriesTable } from "./EntriesTable";

export const dynamic = "force-dynamic";

// SALES (Pato, 2026-12-18, MESITA-7452): Stripe's entries as a plain table,
// read live, and the way into Stripe. The weekly numbers are Analysis › Trends.
export default async function SalesPage() {
  const r = await listStripeEntries();
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.sales} title="Sales" description="Every entry in Stripe, newest first.">
      {r.ok ? <EntriesTable initial={r.page} /> : <Notice tone="error">{`Couldn't read Stripe: ${r.error}. Reload the page to try again.`}</Notice>}
    </ConfigPageLayout>
  );
}
