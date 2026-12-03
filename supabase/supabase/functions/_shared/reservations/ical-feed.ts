// The guest's confirmed tables as an iCal feed, read by the link's token:
// consumer-web-get-calendar-feed's work (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { attachPlaces } from "./reservation-places.ts";
import { PASSED_GRACE_MS } from "./reservation-doc.ts";
import { buildCalendar, type CalendarEvent } from "./ics.ts";
import { stampCalendarFeedRead } from "./calendar-feeds.ts";

const TABLE_MINUTES = 120;
const MAX_EVENTS = 200;

function text(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** The calendar behind `token`, or a plain-text 404 / 500. */
export async function serveCalendarFeed(req: Request, admin: SupabaseClient, token: string): Promise<Response> {
  if (token.length < 32) return text("Not found", 404);

  const { data: feed, error: feedError } = await admin
    .from("consumer_calendar_feeds")
    .select("consumer_id, calendar, off")
    .eq("token", token)
    .maybeSingle();
  if (feedError) {
    console.error("[consumer-web-get-calendar-feed] feed:", feedError.message);
    return text("Try again later", 500);
  }
  if (!feed) return text("Not found", 404);

  // Connected = this calendar read its link. A failed stamp never fails the
  // read: the calendar still gets its tables.
  const { error: stampError } = await stampCalendarFeedRead(admin, token);
  if (stampError) console.error("[consumer-web-get-calendar-feed] stamp:", stampError.message);

  if (feed.off) return calendarResponse(req, buildCalendar("Mesita reservations", []));

  const cutoff = new Date(Date.now() - PASSED_GRACE_MS).toISOString();
  const { data, error } = await admin
    .from("reservation_tickets")
    .select("id, reserved_at, party_size, state, place_id")
    .eq("consumer_id", feed.consumer_id)
    .eq("is_test", false)
    .eq("state", "confirmed")
    .gte("reserved_at", cutoff)
    .order("reserved_at", { ascending: true })
    .limit(MAX_EVENTS);
  if (error) {
    console.error("[consumer-web-get-calendar-feed] tickets:", error.message);
    return text("Try again later", 500);
  }

  const rows = await attachPlaces(admin, data ?? []);
  const events: CalendarEvent[] = [];
  for (const r of rows) {
    if (!r.reserved_at) continue;
    const place = r.place?.name ?? "a restaurant";
    const party = r.party_size ? `Table for ${r.party_size}` : "Table";
    events.push({
      uid: `${r.id}@mesita.ai`,
      start: new Date(r.reserved_at),
      minutes: TABLE_MINUTES,
      title: `${party} · ${place}`,
      location: r.place?.address ?? null,
      description: "Booked with Mesita.",
      url: "https://mesita.ai/me/reservations",
    });
  }

  return calendarResponse(req, buildCalendar("Mesita reservations", events));
}

function calendarResponse(req: Request, body: string): Response {
  return new Response(req.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="mesita.ics"',
      "Cache-Control": "private, max-age=900",
    },
  });
}
