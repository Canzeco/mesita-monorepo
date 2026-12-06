// HOW LONG AGO, THE INSTAGRAM WAY (MESITA-4000, Pato 2026-11-14: "just a
// list with time ago … or maybe date"; answered "2h · 3d, then date"). Every
// Me list (Notifications, Tickets) ends a row with it instead of grouping
// rows under day headings:
//
//   under a minute   now
//   under an hour    5m
//   under a day      2h
//   under a week     3d
//   older            Nov 10        (Nov 10, 2025 when not this year)
//
// A plain module: no React, so lists and tests share it.

import { timeOfDay } from "@mesita/place-profile/lib/money";
import { say, sayLocale } from "@/i18n/say";
import { dateTag } from "@/i18n/date-tag";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** A visit's moment (MESITA-4893): "Today · 10:18 AM", "Yesterday · 9:02 PM",
 *  "Wed, Nov 18 · 9:02 PM", with the year when not this one. In `lng` when
 *  given, else the shared instance's language: "Hoy · 10:18" (MESITA-5954). */
export function visitMoment(iso: string, nowMs: number = Date.now(), lng?: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const d = new Date(at);
  const now = new Date(nowMs);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / DAY);
  const tag = dateTag(sayLocale(lng));
  const date =
    days === 0
      ? say("tickets.today", undefined, lng)
      : days === 1
        ? say("tickets.yesterday", undefined, lng)
        : d.toLocaleDateString(tag, {
            weekday: "short",
            month: "short",
            day: "numeric",
            year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
          });
  return `${date} · ${timeOfDay(d)}`;
}

/** `iso` as "now", "5m", "2h", "3d" or "Nov 10", measured from `nowMs`. A
 *  time a little in the future (a clock skew) reads "now". The date reads in
 *  `lng` when given, else the shared instance's language ("10 nov",
 *  MESITA-5954). */
export function timeAgo(iso: string, nowMs: number = Date.now(), lng?: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const ago = nowMs - at;
  if (ago < MIN) return "now";
  if (ago < HOUR) return `${Math.floor(ago / MIN)}m`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)}h`;
  if (ago < 7 * DAY) return `${Math.floor(ago / DAY)}d`;
  const d = new Date(at);
  return d.toLocaleDateString(dateTag(sayLocale(lng)), {
    month: "short",
    day: "numeric",
    year:
      d.getFullYear() === new Date(nowMs).getFullYear() ? undefined : "numeric",
  });
}
