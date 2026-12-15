// Supabase Edge Function — consumer-calendar-link-get (product caller)
//
// Me › Integrations › Calendar: the signed-in guest's private calendar feed
// links, one per calendar (MESITA-3954, MESITA-4041), made on first ask, with
// whether each calendar is connected (it has read its link) and on.
//
// Body: { reset?: boolean, calendar?: "google"|"apple"|"outlook", on?: boolean }
//   reset              replaces all three links: a link shared by mistake
//                      stops working, and every calendar must be added again
//   calendar + on      switches that calendar on or off; off, its link serves
//                      an empty calendar, so Mesita's tables leave it
// Response: { ok: true, calendars: { google|apple|outlook:
//              { url, last_read_at: string|null, on: boolean } } }
// A `calendar` that is not one of the three, or without a boolean `on`, is
// 400. An empty or unreadable body is {}. 401 for no session.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { type Calendar, CALENDARS, guestCalendarLinks } from "../_shared/reservations/calendar-links.ts";

serveJson("consumer-calendar-link-get", async (req) => {
  const ctx = await requireConsumerRequest(req, {
    signIn: "Sign in to add your reservations to a calendar.",
  });
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;
  const body = await readJsonOr<{ reset?: boolean; calendar?: unknown; on?: unknown }>(req, {});

  if (body.calendar !== undefined) {
    if (!CALENDARS.includes(body.calendar as Calendar) || typeof body.on !== "boolean") {
      return json({ ok: false, error: "calendar must be google, apple or outlook, with on: boolean" }, 400);
    }
  }

  return await guestCalendarLinks(admin, env.url, user.id, body);
});
