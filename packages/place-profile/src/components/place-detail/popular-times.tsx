"use client";

import { useId, useState } from "react";

import type { PlaceDetail } from "../../place-detail";
import { cn } from "../../lib/cn";

import { Box } from "./box";
import { usePlaceProfileT } from "../../i18n";

// ── Popular times (MESITA-2135) ─────────────────────────────────────────
//
// A day picker over `place_profiles.popular_times`, one { day, range } per
// day. Nothing writes that column today (busy hours are never guessed from
// review text, MESITA-2420), so the box renders only when a row carries the
// shape, and hourly bars only when a row carries them, never as invented
// zeros.

const dayKey = (day: string) => day.trim().slice(0, 3).toLowerCase();

/** Today's short weekday in the place zone; a zone Intl rejects reads in UTC. */
function todayShort(tz: string): string {
  const at = new Date();
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: tz || undefined,
    }).format(at);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "UTC",
    }).format(at);
  }
}

export function PopularTimesBox({ place, className }: { place: PlaceDetail; className?: string }) {
  const t = usePlaceProfileT();
  const days = place.popular_times.filter((d) => d.day && d.range);
  const today = todayShort(place.timezone);
  const initial =
    days.find((d) => dayKey(d.day) === dayKey(today))?.day ??
    days[0]?.day ??
    "";
  const [selected, setSelected] = useState(initial);
  const base = useId();

  if (days.length === 0) return null;
  const featured = days.find((d) => d.day === selected) ?? days[0];
  const bars = featured.bars.filter((v) => Number.isFinite(v));

  return (
    <Box title={t("wordPopularTimes")} right={t("wordFromGoogle")} className={className}>
      <div className="flex gap-1" role="tablist" aria-label={t("wordDay")}>
        {days.map((d) => {
          const active = d.day === featured.day;
          return (
            <button
              key={d.day}
              type="button"
              role="tab"
              id={`${base}-tab-${dayKey(d.day)}`}
              aria-selected={active}
              aria-controls={`${base}-panel`}
              onClick={() => setSelected(d.day)}
              className={cn(
                "flex min-h-11 flex-1 items-center justify-center rounded-ds-lg text-ds-caption-1 font-semibold transition",
                active
                  ? "bg-foreground text-background"
                  : "bg-muted/60 text-muted-foreground",
              )}
            >
              {d.day.slice(0, 3)}
            </button>
          );
        })}
      </div>
      <div
        id={`${base}-panel`}
        role="tabpanel"
        aria-labelledby={`${base}-tab-${dayKey(featured.day)}`}
        className="flex flex-col gap-3"
      >
        <p className="text-ds-caption-1 leading-snug">
          <span className="text-muted-foreground">{t("wordBusiest")}{" "}</span>
          <span className="text-foreground font-semibold">{featured.range}</span>
        </p>
        {bars.length > 0 && (
          <div className="flex h-24 items-end gap-1" aria-hidden>
            {bars.map((v, i) => (
              <span
                key={i}
                className="bg-foreground/80 flex-1 rounded-ds-full"
                style={{ height: `${Math.max(Math.min(v, 1), 0.06) * 100}%` }}
              />
            ))}
          </div>
        )}
      </div>
    </Box>
  );
}
