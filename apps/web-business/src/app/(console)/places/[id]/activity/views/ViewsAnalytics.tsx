import Link from "next/link";
import type { PlaceViews } from "@/lib/api/views";
import { Card } from "@/components/shell/Page";
import { count } from "@/components/place-manage/AnalyticsCard";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";
import { DayChart } from "./DayChart";

export type EngagementTab = "views" | "clicks" | "likes";

type Row = { key: string; label: string; value: string; note: string };

const ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-ds-lg px-ds-xl py-ds-lg sm:px-ds-2xl";

/** A row's words: the label, then its one-line meaning (MESITA-7470). */
function Words({ label, note }: { label: string; note: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="text-ds-subhead font-semibold">{label}</span>
      <span className="text-ds-muted text-ds-footnote">{note}</span>
    </span>
  );
}

// Engagement in one card (MESITA-7634, Pato 2026-12-21: "engagement views and
// all that" looked bad: three big numbers, then three pills of the same three
// words, then two more cards). Now the card is a table:
// - Views · Clicks · Likes, one row each: the word, its one line, the number.
//   The row is the picker (a link to `?list=`), so no pills repeat the words;
//   the open one sits on `fill`. Views = the card was on a guest's screen;
//   Clicks = the profile opened, which the data calls a view; Likes.
// - The open one's bars by day (MESITA-7542), then what only it can say:
//   Views, where the card was seen; Clicks, how many guests, how many came
//   back, how many were signed out; Likes, how many clicks became a like, on
//   the chart's own line.
// `data` null: the summary failed; the rows still pick, their numbers "—".
export function EngagementCard({ tab, data, hrefs, locale }: { tab: EngagementTab; data: PlaceViews | null; hrefs: Record<EngagementTab, string>; locale: string }) {
  const a = data?.analytics;
  const s = data?.sources;
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : count(v));
  const top: (Row & { key: EngagementTab })[] = [
    { key: "views", label: word("common.label.views"), value: n(data?.impressions), note: word("monitor.note.views") },
    { key: "clicks", label: word("common.label.clicks"), value: n(a?.views), note: word("monitor.note.clicks") },
    { key: "likes", label: word("monitor.label.likes"), value: n(data?.likes), note: word("monitor.note.likes") },
  ];
  const what = top.find((r) => r.key === tab)!.label;
  // An older server sends no Views by day: no chart, never a flat line of zeros.
  const days = !data || (tab === "views" && data.days.some((d) => d.impressions === undefined))
    ? []
    : data.days.map((d) => ({ day: d.day, n: tab === "views" ? (d.impressions ?? 0) : tab === "clicks" ? d.views : d.likes }));
  const rate = tab === "likes" && data && a && a.views > 0 ? word("monitor.label.likeRate", { rate: `${Math.round((data.likes / a.views) * 100)}%` }) : null;
  const more: Row[] = !data
    ? []
    : tab === "views"
      ? [
          { key: "home", label: word("monitor.label.home"), value: n(s?.home), note: word("monitor.note.home") },
          { key: "search", label: word("monitor.label.search"), value: n(s?.search), note: word("monitor.note.search") },
          { key: "memo", label: word("monitor.label.memo"), value: n(s?.memo), note: word("monitor.note.memo") },
          { key: "social", label: word("monitor.label.social"), value: n(s?.social), note: word("monitor.note.social") },
        ]
      : tab === "clicks" && a
        ? [
            { key: "guests", label: word("monitor.label.guests"), value: count(a.viewers), note: word("monitor.note.guests") },
            { key: "back", label: word("monitor.label.cameBack"), value: count(a.returning), note: word("monitor.note.cameBack") },
            { key: "anon", label: word("monitor.label.anonymous"), value: count(a.anonymous), note: word("monitor.note.anonymous") },
          ]
        : [];
  return (
    <Card className="min-w-0 overflow-hidden p-0 sm:p-0">
      <nav aria-label={word("common.label.engagement")} className="divide-hairline flex flex-col divide-y">
        {top.map((r) => {
          const on = r.key === tab;
          return (
            <Link
              key={r.key}
              href={hrefs[r.key]}
              scroll={false}
              aria-current={on ? "page" : undefined}
              className={cn(ROW, "transition-colors", on ? "bg-ds-fill" : "hover:bg-ds-fill/60", FOCUS_RING_CLASS, "focus-visible:ring-inset focus-visible:ring-offset-0")}
            >
              <Words label={r.label} note={r.note} />
              <span className="font-display text-ds-title-2 font-semibold tabular-nums">{r.value}</span>
            </Link>
          );
        })}
      </nav>
      {days.length ? (
        <div className="border-hairline border-t px-ds-xl py-ds-xl sm:px-ds-2xl">
          <DayChart what={what} days={days} locale={locale} extra={rate} />
        </div>
      ) : null}
      {more.length ? (
        <dl className="divide-hairline border-hairline flex flex-col divide-y border-t">
          {more.map((r) => (
            <div key={r.key} className={ROW}>
              <dt className="min-w-0">
                <Words label={r.label} note={r.note} />
              </dt>
              <dd className="text-ds-subhead font-semibold tabular-nums">{r.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Card>
  );
}
