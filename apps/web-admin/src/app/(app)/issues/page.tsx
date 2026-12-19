import { ConfigPageLayout, Notice } from "@/components/admin-ui";
import { listGoogleIds } from "../logs/actions";
import { getVoucherSales } from "../payments/actions";
import { getReservationsConfig } from "../reservations-config/actions";
import { GoogleIdsCard } from "./GoogleIdsCard";
import { listMoneyIssues } from "./money-issues-actions";
import { MoneyIssuesCard } from "./MoneyIssuesCard";
import { NeedsAttentionCard } from "./NeedsAttentionCard";
import { VoucherDisputeAlertCard } from "./VoucherDisputeAlertCard";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

// ISSUES (MESITA-7412): what only a person can put right, the cards that were
// on Tickets › Sales and Logs. `/money-issues` redirects here (next.config.ts).
// Off the rail since MESITA-7448; refunds are their own page, /refunds.
export default async function IssuesPage() {
  // A failed read is shown, not hidden (MESITA-4142).
  const [sales, issues, reservations, googleIds] = await Promise.all([getVoucherSales(), listMoneyIssues(), getReservationsConfig(), listGoogleIds()]);
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.issues} title="Issues" description="What only a person can put right.">
      {/* MESITA-5138: the chargeback alert, first; hidden when there is none. */}
      {sales.ok ? <VoucherDisputeAlertCard disputes={sales.disputes} /> : <Notice>Couldn&apos;t load voucher disputes: {sales.error}</Notice>}
      {/* The nightly check, stuck purchases and payments, with Retry settle
          and Mark resolved. `/money-issues` lands on its anchor. */}
      <MoneyIssuesCard initial={issues.ok ? issues : null} loadError={issues.ok ? null : issues.error} />
      <NeedsAttentionCard
        rows={reservations.ok ? reservations.needsAttention : []}
        error={reservations.ok ? reservations.needsAttentionError : reservations.error}
        more={reservations.ok ? reservations.needsAttentionMore : false}
        cap={reservations.ok ? reservations.needsAttentionCap : null}
      />
      <GoogleIdsCard result={googleIds} />
    </ConfigPageLayout>
  );
}
