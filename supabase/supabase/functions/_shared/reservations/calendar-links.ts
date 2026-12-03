// The guest's private calendar feed links, made on first ask, reset or
// switched on/off: consumer-web-get-calendar-link's work (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { newLinkToken } from "../core/link-token.ts";
import { setCalendarFeedOff, upsertCalendarFeeds } from "./calendar-feeds.ts";

export const CALENDARS = ["google", "apple", "outlook"] as const;
export type Calendar = typeof CALENDARS[number];
type Row = { calendar: Calendar; token: string; last_read_at: string | null; off: boolean };

/** Every calendar's link for the guest, after any reset or on/off switch. */
export async function guestCalendarLinks(
  admin: SupabaseClient,
  supabaseUrl: string,
  consumerId: string,
  body: { reset?: boolean; calendar?: unknown; on?: unknown },
): Promise<Response> {
  let rows: Row[] = [];
  if (!body.reset) {
    const { data, error } = await admin
      .from("consumer_calendar_feeds")
      .select("calendar, token, last_read_at, off")
      .eq("consumer_id", consumerId);
    if (error) return json({ ok: false, error: error.message }, 500);
    rows = (data ?? []) as Row[];
  }

  const missing = CALENDARS.filter((c) => !rows.some((r) => r.calendar === c));
  if (missing.length > 0) {
    const now = new Date().toISOString();
    const fresh: Row[] = missing.map((calendar) => ({ calendar, token: newLinkToken(), last_read_at: null, off: false }));
    const { error } = await upsertCalendarFeeds(
      admin,
      fresh.map((r) => ({ consumer_id: consumerId, calendar: r.calendar, token: r.token, created_at: now, last_read_at: null, off: false })),
    );
    if (error) return json({ ok: false, error: error.message }, 500);
    rows = [...rows.filter((r) => !missing.includes(r.calendar)), ...fresh];
  }

  // Rows exist before on/off (MESITA-4141). A first request that turns a
  // calendar off used to update zero rows, then create them with off:false.
  if (body.calendar !== undefined && typeof body.on === "boolean") {
    const { error } = await setCalendarFeedOff(admin, consumerId, body.calendar as Calendar, !body.on);
    if (error) return json({ ok: false, error: error.message }, 500);
    rows = rows.map((r) => r.calendar === body.calendar ? { ...r, off: !body.on } : r);
  }

  const feed = `${supabaseUrl}/functions/v1/consumer-web-get-calendar-feed?token=`;
  const calendars = Object.fromEntries(
    rows.map((r) => [r.calendar, { url: feed + encodeURIComponent(r.token), last_read_at: r.last_read_at, on: !r.off }]),
  );
  return json({ ok: true, calendars });
}
