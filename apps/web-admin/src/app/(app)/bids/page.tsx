import { ConfigPageLayout, Notice, PageTabs } from "@/components/admin-ui";
import { listBids, type BidFilter } from "./actions";
import { BidsTable } from "./BidsTable";
import { bidsFaqs } from "./faqs";

export const dynamic = "force-dynamic";

// BIDS (MESITA-7662): every bid as one plain table, newest first, read
// through admin-bids-list. Each tab is a link that reads only its own bids.
// No totals: the weekly numbers belong on Analysis › Trends.
const FILTERS: readonly { key: BidFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "waiting", label: "Waiting" },
  { key: "accepted", label: "Accepted" },
  { key: "ended", label: "Ended" },
  { key: "cancelled", label: "Cancelled" },
];
const TABS = FILTERS.map((f, i) => ({ href: i === 0 ? "/bids" : `/bids?filter=${f.key}`, label: f.label }));

export default async function BidsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { filter } = await searchParams;
  const at = Math.max(0, FILTERS.findIndex((f) => f.key === filter));
  const { key } = FILTERS[at];
  const r = await listBids(key);
  return (
    <ConfigPageLayout
      faqs={bidsFaqs(r.ok ? r.page.rules : null)}
      title="Bids"
      description="Every bid, where it went and who took it."
      subnav={<PageTabs label="Bids" tabs={TABS} current={TABS[at].href} />}
    >
      {r.ok ? <BidsTable key={key} filter={key} initial={r.page} /> : <Notice tone="error">{`Couldn't read the bids: ${r.error}. Reload the page to try again.`}</Notice>}
    </ConfigPageLayout>
  );
}
