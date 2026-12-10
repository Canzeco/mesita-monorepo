import type { PlaceViews } from "@/lib/business-api";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";

// The four numbers on top of Views (MESITA-4675; four since MESITA-6549):
// Views · Guests who viewed · Likes · Shares. Every number is synthesized by
// business-place-views-get from the raw events on this load; nothing is
// stored. Anonymous views, Returning guests and the 7/30-day counts were
// dropped on purpose.
export function ViewsAnalytics({ data }: { data: PlaceViews }) {
  const a = data.analytics;
  return (
    <AnalyticsCard
      rows={[
        ["Views", count(a.views)],
        ["Guests who viewed", count(a.viewers)],
        ["Likes", count(data.likes)],
        ["Shares", count(data.shares)],
      ]}
    />
  );
}
