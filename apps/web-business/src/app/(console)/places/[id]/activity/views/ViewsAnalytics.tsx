import type { PlaceViews } from "@/lib/api/views";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { word } from "@/i18n/word";
import { DayChart } from "./DayChart";

// The numbers on top of Engagement (MESITA-7470, Pato: "Views, Clicks,
// Likes"; one page since MESITA-7474): Views = the place's card was on a
// guest's screen, opened or not; Clicks = the profile was opened, which the
// data still calls a view; Likes. No Shares (MESITA-7496, Pato: "views
// clicks and likes"). All from
// business-place-views-get on this load; "—" when the server sends no Views.
export function ViewsAnalytics({ data }: { data: PlaceViews }) {
  return (
    <AnalyticsCard
      rows={[
        [word("common.label.views"), data.impressions === null ? "—" : count(data.impressions), word("monitor.note.views")],
        [word("common.label.clicks"), count(data.analytics.views), word("monitor.note.clicks")],
        [word("monitor.label.likes"), count(data.likes), word("monitor.note.likes")],
      ]}
    />
  );
}

export type EngagementTab = "views" | "clicks" | "likes";

// Each of the three has its own analytics (MESITA-7542, Pato: "you must have
// analytics for views and clicks and likes, not only views"): the same chart
// by day, then what only that one can say. Views: where the card was seen
// (a count never says who). Clicks: how many guests, how many came back, how
// many were signed out. Likes: how many of the clicks became a like, on the chart's own line.
export function EngagementAnalytics({ tab, data, locale }: { tab: EngagementTab; data: PlaceViews; locale: string }) {
  const a = data.analytics;
  const s = data.sources;
  const n = (v: number | undefined) => (v === undefined ? "—" : count(v));
  const what = tab === "views" ? word("common.label.views") : tab === "clicks" ? word("common.label.clicks") : word("monitor.label.likes");
  // An older server sends no Views by day: no chart, never a flat line of zeros.
  const days = tab === "views" && data.days.some((d) => d.impressions === undefined)
    ? []
    : data.days.map((d) => ({ day: d.day, n: tab === "views" ? (d.impressions ?? 0) : tab === "clicks" ? d.views : d.likes }));
  // Likes and clicks are on top already, so Likes adds only how many clicks became one.
  const rate = tab === "likes" && a.views > 0 ? word("monitor.label.likeRate", { rate: `${Math.round((data.likes / a.views) * 100)}%` }) : null;
  return (
    <>
      <DayChart what={what} days={days} locale={locale} extra={rate} />
      {tab === "views" ? (
        <AnalyticsCard
          rows={[
            [word("monitor.label.home"), n(s?.home), word("monitor.note.home")],
            [word("monitor.label.search"), n(s?.search), word("monitor.note.search")],
            [word("monitor.label.memo"), n(s?.memo), word("monitor.note.memo")],
            [word("monitor.label.social"), n(s?.social), word("monitor.note.social")],
          ]}
        />
      ) : tab === "clicks" ? (
        <AnalyticsCard
          rows={[
            [word("monitor.label.guests"), count(a.viewers), word("monitor.note.guests")],
            [word("monitor.label.cameBack"), count(a.returning), word("monitor.note.cameBack")],
            [word("monitor.label.anonymous"), count(a.anonymous), word("monitor.note.anonymous")],
          ]}
        />
      ) : null}
    </>
  );
}
