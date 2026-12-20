import type { PlaceViews } from "@/lib/api/views";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { word } from "@/i18n/word";

// The numbers on top of Views & Clicks (MESITA-7470, Pato: "Views, Clicks,
// Likes"): Views = the place's card was on a guest's screen, opened or not;
// Clicks = the profile was opened, which the data still calls a view. Then the
// guests who clicked and the shares. Likes has its own page. All from
// business-place-views-get on this load; "—" when the server sends no Views.
export function ViewsAnalytics({ data }: { data: PlaceViews }) {
  return (
    <AnalyticsCard
      rows={[
        [word("common.label.views"), data.impressions === null ? "—" : count(data.impressions), word("monitor.note.views")],
        [word("common.label.clicks"), count(data.analytics.views), word("monitor.note.clicks")],
        [word("monitor.label.guestsWhoClicked"), count(data.analytics.viewers), word("monitor.note.guestsWhoClicked")],
        [word("monitor.label.shares"), count(data.shares), word("monitor.note.shares")],
      ]}
    />
  );
}
