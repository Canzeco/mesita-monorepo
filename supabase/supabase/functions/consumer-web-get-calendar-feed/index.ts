// Supabase Edge Function — consumer-web-get-calendar-feed (product caller)
//
// MESITA-3954: the guest's reservations as an iCal feed. Google Calendar,
// Apple Calendar and Outlook subscribe to this URL and re-read it on their
// own schedule, so a new table appears and a cancelled one disappears with
// no action from the guest. Public (calendar servers carry no session): the
// token from consumer-web-get-calendar-link is the only key, and it opens
// one guest's upcoming tables and nothing else.
//
// GET ?token=<token>  →  text/calendar
//
// Every read stamps the link's last_read_at: a calendar that has read its
// link is "connected" in Me › Calendar (MESITA-4041). A link switched off
// there serves an empty calendar, so Mesita's tables leave that calendar on
// its next sync.
//
// Lists confirmed tables only (MESITA-5308, Pato: "only save when
// confirmed"), whose slot hasn't passed, never operator test tickets. Each is
// a 2-hour event in UTC; the calendar shows it in the reader's own zone. The
// event's UID is the ticket id, so a calendar moves it in place on a change:
// a reschedule puts the ticket back to pending, so the old day leaves on the
// next sync and the new day appears once the place confirms it; a cancelled
// table leaves (removed, never greyed out: a subscribed calendar takes no
// per-event colour, and Google hides cancelled entries).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { serveCalendarFeed } from "../_shared/reservations/ical-feed.ts";

serveJson("consumer-web-get-calendar-feed", async (req) => {
  const ctx = openRequest(req, ["GET", "HEAD"]);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const token = new URL(req.url).searchParams.get("token") ?? "";
  return await serveCalendarFeed(req, admin, token);
});
