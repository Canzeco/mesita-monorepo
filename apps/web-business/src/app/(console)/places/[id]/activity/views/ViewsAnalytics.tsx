import type { PlaceViews, ViewsList } from "@/lib/api/views";
import { AnalyticsCard, count, type AnalyticsRow } from "@/components/place-manage/AnalyticsCard";

// The numbers on top of Views (MESITA-4675, MESITA-6549): Views · Guests who
// viewed · Shares; and of Likes, apart since MESITA-7262: Likes · Guests who
// viewed. Every number is synthesized by
// business-place-views-get from the raw events on this load; nothing is
// stored. Anonymous views, Returning guests and the 7/30-day counts were
// dropped on purpose.
export function ViewsAnalytics({ data, list }: { data: PlaceViews; list: ViewsList }) {
  const a = data.analytics;
  const viewers: AnalyticsRow = ["Guests who viewed", count(a.viewers)];
  return (
    <AnalyticsCard
      rows={list === "likes" ? [["Likes", count(data.likes)], viewers] : [["Views", count(a.views)], viewers, ["Shares", count(data.shares)]]}
    />
  );
}
