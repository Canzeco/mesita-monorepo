import type { PlaceViews } from "@/lib/api/views";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { word } from "@/i18n/word";

// The numbers on top of Views (MESITA-4675, MESITA-6549): Views · Guests who
// viewed · Shares. Likes has none: its one number is on the table's title
// (MESITA-7272). Every number is synthesized by business-place-views-get from
// the raw events on this load; nothing is stored. Anonymous views, Returning
// guests and the 7/30-day counts were dropped on purpose.
export function ViewsAnalytics({ data }: { data: PlaceViews }) {
  return (
    <AnalyticsCard
      rows={[
        [word("common.label.views"), count(data.analytics.views)],
        [word("monitor.label.guestsWhoViewed"), count(data.analytics.viewers)],
        [word("monitor.label.shares"), count(data.shares)],
      ]}
    />
  );
}
