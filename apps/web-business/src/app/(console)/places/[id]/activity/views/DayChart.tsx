import { count } from "@/components/place-manage/AnalyticsCard";
import { word } from "@/i18n/word";

// One number per day, as bars (MESITA-7542, Pato: "you must have analytics for
// views and clicks and likes, not only views"): the same chart for each of
// Engagement's three. The server sends every day of the period, empty ones
// included, in the place's timezone. Drawn with boxes, no chart library.
// Inside Engagement's one card since MESITA-7634, so no card of its own.

const dayLabel = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

export function DayChart({ what, days, locale, extra }: { what: string; days: { day: string; n: number }[]; locale: string; /** One more fact on the quiet line. */ extra?: string | null }) {
  if (!days.length) return null;
  const most = Math.max(...days.map((d) => d.n));
  const title = word("monitor.label.perDay", { what });
  return (
    <div className="flex min-w-0 flex-col gap-ds-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-ds-subhead font-semibold">{title}</h2>
        <p className="text-muted-foreground text-ds-footnote tabular-nums">
          {word("monitor.label.lastDays", { days: days.length })} · {word("monitor.label.mostInADay", { n: count(most) })}
          {extra ? ` · ${extra}` : null}
        </p>
      </div>
      <ol role="img" aria-label={title} className="border-hairline flex h-40 items-end gap-px border-b sm:gap-1">
        {days.map((d) => (
          <li
            key={d.day}
            title={`${dayLabel(d.day, locale)} · ${count(d.n)}`}
            className="group flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={d.n > 0 ? "bg-action-business block w-full rounded-t-sm group-hover:opacity-80" : "bg-border block w-full"}
              style={{ height: d.n > 0 ? `${Math.max(3, (d.n / most) * 100)}%` : "1px" }}
            />
          </li>
        ))}
      </ol>
      <div className="text-muted-foreground -mt-2 flex justify-between text-ds-footnote tabular-nums">
        <span>{dayLabel(days[0].day, locale)}</span>
        <span>{dayLabel(days[days.length - 1].day, locale)}</span>
      </div>
    </div>
  );
}
