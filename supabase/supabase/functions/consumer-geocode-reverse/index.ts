// Supabase Edge Function — consumer-geocode-reverse (product caller)
//
// Home's location sheet names where the guest stands (MESITA-2466): the
// Current location row reads "Current location · Tecnológico". POST
// `{ lat, lng }` → `{ ok: true, name, areas, suggestedName, formattedAddress }`
// (the most local of neighbourhood · sublocality · city, and the sheet's
// "Around you" rows, MESITA-2471: each area with its rectangle, from the same
// answer) or `{ ok: false, code, error? }` (every non-2xx carries `error`).
//
// A PIN (MESITA-2500): `{ lat, lng, precision: "pin" }` names a saved
// location's pin while the guest places it on a map. Snapped to ~11 m, one
// unfiltered Geocoding call, and only for a signed-in guest (the anon JWT is
// public, and ~11 m cells multiply the distinct calls a script could buy).
// `suggestedName` is the colonia, else the municipio, else "city, state";
// `formattedAddress` is "<street> <number>". Any other `precision` answers
// `bad_precision`.
//
// Codes (Docs › Discovery › Reverse geocode codes): `bad_point` and
// `bad_precision` (the request), `sign_in_required` (a pin without a
// session), `google_unreachable` / `google_over_query_limit` /
// `google_unknown_error` (try again later), `google_request_denied` /
// `google_over_daily_limit` (the key: an operator fix), `no_area_name`
// (Google had nothing here).
//
// One Google Geocoding (reverse) call per snapped point; repeats in this
// isolate come from the caches below, one per precision, and the client
// keeps each answer for the visit. Errors carry real statuses (400 bad input,
// 401 sign_in_required, 429 for Mesita's own per-caller limit, 502 for every
// Google failure, rate limits included);
// the client's invokeEF reads `code` from a non-2xx body and the pin picker
// branches on `code`, never the status (MESITA-2855). `no_area_name` stays
// 200: Google answered, it just had no name here, and the picker treats it
// as final.
//
// Limited per caller (MESITA-5969): every call may be a paid Google request,
// so each valid one takes one slot of reverse_geocodes_per_caller_hour
// (Admin › Limits), counted by the signed-in user's id or else by a keyed
// hash of the caller's address. Over it: 429 `google_over_query_limit` with
// `retry_at`, a code the pin picker already reads as "try again later"; the
// hit is logged in app_limit_hits.
//
// JWT-protected: clients send the Supabase anon JWT in Authorization.
//
// Local:  supabase functions serve consumer-geocode-reverse
// Deploy: supabase functions deploy consumer-geocode-reverse

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { getOptionalAuthedUser } from "../_shared/core/auth.ts";
import { readPoint, readPrecision } from "../_shared/integrations/google/reverse-geocode.ts";
import { namePoint } from "../_shared/discovery/name-point.ts";
import { callerLimitRefusal, callerLimitSubject } from "../_shared/core/limits.ts";

serveJson("consumer-geocode-reverse", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env } = ctx;

  const bodyRes = await readJson<{ lat?: unknown; lng?: unknown; precision?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const point = readPoint(bodyRes.body);
  if (!point) return json({ ok: false, code: "bad_point", error: "Send a finite lat and lng." }, 400);
  const precision = readPrecision(bodyRes.body);
  if (!precision) {
    return json({ ok: false, code: "bad_precision", error: 'precision must be "pin" or omitted' }, 400);
  }
  let userId: string | undefined;
  if (precision === "pin") {
    const { user } = await getOptionalAuthedUser(req, env);
    if (!user) return json({ ok: false, code: "sign_in_required", error: "Sign in to name a pin." }, 401);
    userId = user.id;
  }

  const refused = await callerLimitRefusal(
    ctx.admin,
    "consumer-geocode-reverse",
    "reverse_geocodes_per_caller_hour",
    await callerLimitSubject(req, env, userId),
    { code: "google_over_query_limit", error: "Too many place-name lookups right now. Try again later." },
  );
  if (refused) return refused;

  return await namePoint(point, precision);
});
