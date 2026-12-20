import type { PlaceViews } from "@/lib/api/views";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { word } from "@/i18n/word";

// The numbers on top of Engagement (MESITA-7470, Pato: "Views, Clicks,
// Likes"; one page since MESITA-7474): Views = the place's card was on a
// guest's screen, opened or not; Clicks = the profile was opened, which the
// data still calls a view; Likes; then the shares. All from
// business-place-views-get on this load; "—" when the server sends no Views.
export function ViewsAnalytics({ data }: { data: PlaceViews }) {
  return (
    <AnalyticsCard
      rows={[
        [word("common.label.views"), data.impressions === null ? "—" : count(data.impressions), word("monitor.note.views")],
        [word("common.label.clicks"), count(data.analytics.views), word("monitor.note.clicks")],
        [word("monitor.label.likes"), count(data.likes), word("monitor.note.likes")],
        [word("monitor.label.shares"), count(data.shares), word("monitor.note.shares")],
      ]}
    />
  );
}
