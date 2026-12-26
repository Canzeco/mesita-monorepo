// Supabase Edge Function — consumer-places-suggest (product caller)
//
// Consumer Search name-bar. Fast = Autocomplete (default). Deep = Google
// Autocomplete + Text Search after idle, one list after dropping overlaps.
// A mode other than fast or deep is a 400 `unknown_mode`; Google failing on
// every query a mode ran is a 502, never an empty list (MESITA-2894).
// Autocomplete and Text Search never take a country — both stay Any.
// Membership is a boolean `enriched` on each row; the client paints the
// point and never shows source section labels. Admin Manage Single Place
// uses the same lane (deep). Business suggest and suggestPlaces were
// retired in MESITA-2090.
// Word answers with TWO entities (MESITA-1403): this caller alone opts
// into Location rows (`kind: "location"`), and `anchorPlaceId` resolves a
// picked Location's coordinates + viewport — one Details call per pick.
// `previewPlaceId` answers the Generate dialog's Google preview (photo,
// category, stars) — one Details call per dialog open (MESITA-2941) — and
// `addable`, whether this guest may add the place (MESITA-4681).
// `mode: "address"` is the phone's Save an address search (MESITA-6914):
// one Autocomplete call for street addresses only, `{ addresses }`.
//
// JWT-protected: clients send the Supabase anon JWT in Authorization.
// Anonymous (anon key only, no user session) still get predictions. Only a
// `previewPlaceId` call reads the session: a broken one there is 401
// `session_invalid`.
//
// Request: POST { input?, sessionToken?, lat?, lng?, mode?, anchorPlaceId?,
// previewPlaceId? }; an `anchorPlaceId` wins over `previewPlaceId`, which
// wins over a search. `mode` absent or null = fast; lat/lng count only as a
// finite pair. Bad JSON is 400. The limit is taken before any branch.
//
// Limited per caller (MESITA-5969): every call is a paid Google request, so
// each one (a search, an anchor, a preview) first takes one slot of the limit
// google_suggests_per_caller_hour (Admin › Etcetera), counted by the signed-in
// user's id or else by a keyed hash of the caller's address. Over it: 429
// `google_over_query_limit` with `retry_at`, Google's own "try later" code,
// which the bar shows as its plain error line; the hit is logged in
// app_limit_hits.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { classifyCaller } from "../_shared/core/auth.ts";
import { runConsumerNamePipeline } from "../_shared/discovery/name-pipeline.ts";
import { runAddressSearch, runLocationAnchor, runPlacePreview } from "../_shared/discovery/suggest-handlers.ts";
import { callerLimitRefusal, callerLimitSubject } from "../_shared/core/limits.ts";

type Body = {
  input?: string;
  sessionToken?: string;
  lat?: number;
  lng?: number;
  mode?: unknown;
  /** A picked Location's Google place id — anchor resolve, not a search. */
  anchorPlaceId?: string;
  /** A Google-only place's id — the Generate dialog's preview (MESITA-2941). */
  previewPlaceId?: string;
};

serveJson("consumer-places-suggest", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const refused = await callerLimitRefusal(
    ctx.admin,
    "consumer-places-suggest",
    "google_suggests_per_caller_hour",
    await callerLimitSubject(req, env),
    { code: "google_over_query_limit", error: "Too many searches right now. Try again later." },
  );
  if (refused) return refused;

  if (typeof body.anchorPlaceId === "string" && body.anchorPlaceId.trim()) {
    return await runLocationAnchor(body.anchorPlaceId, body.sessionToken);
  }
  if (typeof body.previewPlaceId === "string" && body.previewPlaceId.trim()) {
    // Who is asking decides whether Generate is on (MESITA-4681): an
    // anonymous visitor sees the place, never the button.
    const who = await classifyCaller(req, env);
    if (!who.ok) return who.response;
    return await runPlacePreview(body.previewPlaceId, ctx.admin, who.user?.id ?? null);
  }

  const lat = typeof body.lat === "number" && Number.isFinite(body.lat)
    ? body.lat
    : null;
  const lng = typeof body.lng === "number" && Number.isFinite(body.lng)
    ? body.lng
    : null;

  // Save an address (MESITA-6914): street addresses only, no places or
  // cities; the pick resolves through anchorPlaceId above.
  if (body.mode === "address") {
    return await runAddressSearch(
      typeof body.input === "string" ? body.input : "",
      body.sessionToken,
      lat != null && lng != null ? { lat, lng } : null,
    );
  }

  // Word alone answers with Locations (the matrix) — Admin Name stays
  // Places-only.
  return await runConsumerNamePipeline(env, {
    input: body.input,
    sessionToken: body.sessionToken,
    lat,
    lng,
    mode: body.mode == null ? "fast" : String(body.mode),
  });
});
