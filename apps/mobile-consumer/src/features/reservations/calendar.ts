// The guest's three calendar links (MESITA-3954, MESITA-4041), shared by
// Bookings' Calendar tab and a booking's "Keep in your calendar"
// (MESITA-5308) under one query key, so either updates both.

import { z } from "zod";
import i18n from "@/lib/i18n/config";

import { callEdge } from "@/lib/edge";

export const CALENDARS_KEY = ["calendars"] as const;

export const feed = z.object({
  url: z.string().catch(""),
  on: z.boolean().catch(false),
  last_read_at: z.string().nullish().catch(null),
});

export const answer = z.object({
  calendars: z.object({ google: feed, apple: feed, outlook: feed }),
});

export type Kind = "google" | "apple" | "outlook";
export type Feed = z.infer<typeof feed>;

export const ROWS: { kind: Kind; label: string; app: string }[] = [
  { kind: "google", label: "Google Calendar", app: "Google Calendar" },
  { kind: "apple", label: "Apple Calendar", app: "Apple Calendar" },
  { kind: "outlook", label: "Outlook", app: "Outlook" },
];

export function loadCalendars(body: Record<string, unknown>, signal?: AbortSignal) {
  return callEdge("consumer-calendar-link-get", body, answer, { signal, mutation: Object.keys(body).length > 0 });
}

export function webcal(https: string): string {
  return https.replace(/^https?:\/\//, "webcal://");
}

export function subscribeUrl(kind: Kind, https: string): string {
  if (kind === "google") return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal(https))}`;
  if (kind === "apple") return webcal(https);
  return `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${encodeURIComponent("Mesita reservations")}`;
}

/** "Synced 5m ago", in the guest's language (MESITA-5954): "Sincronizado
 *  hace 5m". */
export function synced(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return i18n.t("bookings.calendar.synced");
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return i18n.t("bookings.calendar.syncedNow");
  if (minutes < 60) return i18n.t("bookings.calendar.syncedAgo", { ago: `${minutes}m` });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return i18n.t("bookings.calendar.syncedAgo", { ago: `${hours}h` });
  return i18n.t("bookings.calendar.syncedAgo", { ago: `${Math.round(hours / 24)}d` });
}
