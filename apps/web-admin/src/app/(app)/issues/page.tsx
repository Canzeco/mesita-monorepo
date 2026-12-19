import { ConfigPageLayout, Notice, PageTabs } from "@/components/admin-ui";
import { listGoogleIds } from "../logs/actions";
import { getVoucherSales } from "../payments/actions";
import { getPayouts } from "../payouts/actions";
import { PayoutsClient } from "../payouts/PayoutsClient";
import { getReservationsConfig } from "../reservations-config/actions";
import { GoogleIdsCard } from "./GoogleIdsCard";
import { listMoneyIssues } from "./money-issues-actions";
import { MoneyIssuesCard } from "./MoneyIssuesCard";
import { NeedsAttentionCard } from "./NeedsAttentionCard";
import { VoucherDisputeAlertCard } from "./VoucherDisputeAlertCard";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";
// Refunds pays several rows in one press, several calls to Stripe each.
export const maxDuration = 300;

// ISSUES (MESITA-7412): everything that waits for a person, in two tabs. To
// fix holds the cards that were on Tickets › Sales and Logs; Refunds pays the
// guests of a place whose Commerce account ended. Each tab reads only its own
// data. `/money-issues`, `/payouts/refunds` and `/tickets?tab=refunds`
// redirect here (next.config.ts). Off the rail since MESITA-7448.
const TABS = [
  { href: "/issues", label: "To fix" },
  { href: "/issues?tab=refunds", label: "Refunds" },
] as const;

export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const refunds = (await searchParams).tab === "refunds";
  return (
    <ConfigPageLayout
      faqs={PAGE_FAQS.issues}
      title="Issues"
      description="What only a person can put right."
      subnav={<PageTabs label="Issues" tabs={TABS} current={TABS[refunds ? 1 : 0].href} />}
    >
      {refunds ? <RefundsTab /> : <FixTab />}
    </ConfigPageLayout>
  );
}

async function FixTab() {
  // A failed read is shown, not hidden (MESITA-4142).
  const [sales, issues, reservations, googleIds] = await Promise.all([getVoucherSales(), listMoneyIssues(), getReservationsConfig(), listGoogleIds()]);
  return (
    <div className="flex flex-col gap-6">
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
    </div>
  );
}

/** Refunds (MESITA-7133): pays the guests of a restaurant whose Commerce
 *  account ended, from what that restaurant paid Mesita. */
async function RefundsTab() {
  const res = await getPayouts("refunds");
  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground text-sm">Credit locked when a restaurant&apos;s Commerce account ended, paid to each guest&apos;s bank account.</p>
      <PayoutsClient page="refunds" initial={res.ok ? res.data : null} loadError={res.ok ? null : res.error} />
    </div>
  );
}
