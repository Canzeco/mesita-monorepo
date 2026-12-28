import type { PlaceViews } from "@/lib/api/views";
import { Card } from "@/components/shell/Page";
import { AnalyticsCard, count } from "@/components/place-manage/AnalyticsCard";
import { word } from "@/i18n/word";
import { DayChart, type ChartTone } from "./DayChart";

type Row = { key: string; label: string; value: string; note: string };

const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : count(v));

// Views wears the Activity pattern (MESITA-7650, Pato 2026-12-21: "keep
// design consistency across all the activity pages"): the row of numbers on
// top, the same tiles as Customers or Visits, then the graphics, then one
// table. It was one card of picker rows for a day (MESITA-7634).

/** Views · Opens · Likes, the page's numbers (MESITA-7496). Views = the card
 *  was on a guest's screen; Opens = the profile opened, which the data calls
 *  a view. `data` null: the summary failed, every number reads "—". */
export function EngagementNumbers({ data }: { data: PlaceViews | null }) {
  return (
    <AnalyticsCard
      rows={[
        [word("common.label.views"), n(data?.impressions), word("monitor.note.views")],
        [word("common.label.clicks"), n(data?.analytics.views), word("monitor.note.clicks")],
        [word("monitor.label.likes"), n(data?.likes), word("monitor.note.likes")],
      ]}
    />
  );
}

// The graphics (MESITA-7650, Pato: "try using different color or something
// ... or maybe do separate views and opens and likes"): each of the three has
// its own chart by day in its own colour (grey, ink, pink: seen, opened,
// liked), three across under its own number from `xl`, stacked below it. Under
// each chart, what only it can say: Views, where the card was seen; Opens, how
// many guests, how many came back, how many were signed out; Likes, how many
// opens became a like. Nothing picks anything: all three always show.
export function EngagementCharts({ data, locale }: { data: PlaceViews; locale: string }) {
  const a = data.analytics;
  const s = data.sources;
  // An older server sends no Views by day: no chart, never a flat line of zeros.
  const viewDays = data.days.some((d) => d.impressions === undefined) ? [] : data.days.map((d) => ({ day: d.day, n: d.impressions ?? 0 }));
  const cols: { key: ChartTone; label: string; days: { day: string; n: number }[]; rows: Row[] }[] = [
    {
      key: "views",
      label: word("common.label.views"),
      days: viewDays,
      rows: [
        { key: "home", label: word("monitor.label.home"), value: n(s?.home), note: word("monitor.note.home") },
        { key: "search", label: word("monitor.label.search"), value: n(s?.search), note: word("monitor.note.search") },
        // Memo's chat is closed (MESITA-7217): its row shows only where it has a count (Pato, 2026-12-28).
        ...(s?.memo ? [{ key: "memo", label: word("monitor.label.memo"), value: n(s.memo), note: word("monitor.note.memo") }] : []),
        { key: "social", label: word("monitor.label.social"), value: n(s?.social), note: word("monitor.note.social") },
      ],
    },
    {
      key: "clicks",
      label: word("common.label.clicks"),
      days: data.days.map((d) => ({ day: d.day, n: d.views })),
      rows: [
        { key: "guests", label: word("monitor.label.guests"), value: count(a.viewers), note: word("monitor.note.guests") },
        { key: "back", label: word("monitor.label.cameBack"), value: count(a.returning), note: word("monitor.note.cameBack") },
        { key: "anon", label: word("monitor.label.anonymous"), value: count(a.anonymous), note: word("monitor.note.anonymous") },
      ],
    },
    {
      key: "likes",
      label: word("monitor.label.likes"),
      days: data.days.map((d) => ({ day: d.day, n: d.likes })),
      rows: [
        { key: "rate", label: word("monitor.label.likeRate"), value: a.views > 0 ? `${Math.round((data.likes / a.views) * 100)}%` : "—", note: word("monitor.note.likeRate") },
      ],
    },
  ];
  return (
    <Card className="min-w-0 overflow-hidden p-0 sm:p-0">
      {/* The numbers card's own grid lines, so a chart sits under its number. */}
      <div className="-mr-px -mb-px grid grid-cols-1 xl:grid-cols-3">
        {cols.map((c) => (
          <section key={c.key} className="border-hairline flex min-w-0 flex-col border-r border-b">
            {c.days.length ? (
              <div className="p-4 sm:px-6 sm:py-6">
                <DayChart what={c.label} tone={c.key} days={c.days} locale={locale} />
              </div>
            ) : null}
            <dl className={c.days.length ? "divide-hairline border-hairline flex flex-col divide-y border-t" : "divide-hairline flex flex-col divide-y"}>
              {c.rows.map((r) => (
                <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-ds-lg px-4 py-ds-lg sm:px-6">
                  <dt className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-ds-subhead font-semibold">{r.label}</span>
                    <span className="text-ds-muted text-ds-footnote">{r.note}</span>
                  </dt>
                  <dd className="text-ds-subhead font-semibold tabular-nums">{r.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Card>
  );
}
