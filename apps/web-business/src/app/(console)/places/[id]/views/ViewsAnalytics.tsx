import type { PlaceViews } from "@/lib/business-api";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";

// Analytics on top of Views (MESITA-4675, Pato: "do add analytics at the
// top"). Every number is synthesized by business-place-views-get from the
// raw events on this load; nothing is stored. Views, the headline, takes the
// full row on a phone (MESITA-5779), so the other eight read as four even
// pairs at 375 px instead of leaving Shares alone on a half row; from sm it
// is one cell of the 3-across grid as before.
export function ViewsAnalytics({ data }: { data: PlaceViews }) {
  const a = data.analytics;
  return (
    <AnalyticsCard
      rows={[
        ["Views", count(a.views), "wide"],
        ["Anonymous views", count(a.anonymous)],
        ["Guests who viewed", count(a.viewers)],
        ["Returning guests", count(a.returning)],
        ["Last 7 days", count(a.views7d)],
        ["Last 30 days", count(a.views30d)],
        ["Guests, last 30 days", count(a.viewers30d)],
        ["Likes", count(data.likes)],
        ["Shares", count(data.shares)],
      ]}
    />
  );
}
