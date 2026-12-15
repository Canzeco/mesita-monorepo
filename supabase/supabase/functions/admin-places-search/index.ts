// Supabase Edge Function — admin-places-search
//
// Super-admin place lookup for the admin console. Returns Mesita places by
// Google Place ID (Mesita Search's paste, the Write box, Manage Single
// Place); the admin console then drives a place through the admin-*
// place EFs.
//
// Two read modes, checked in this order: `all` (the WHOLE catalog, for
// Mesita Search's All places button) and `googlePlaceIds` (a paste). Both
// shape the same row. `all` answers one batch of up to ALL_MAX_ROWS places
// by id and a `next` cursor; the caller passes it back as `after` until
// `next` is null, so the console holds every place and its state filters
// cover the whole catalog (MESITA-3595).
//
// Body: { all: true, after? } | { googlePlaceIds: string[] (up to 250 unique,
//   each at least 18 characters) }, limit?: 1..250 (default: the paste's
//   size). Neither: 400. `all` wins when both are sent.
//
// Auth: caller's JWT email must be in public.super_admins.
// verify_jwt = true gates non-bearer callers at the gateway.


import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { searchPlaces } from "../_shared/admin/place-search.ts";

type Body = {
  limit?: unknown;
  googlePlaceIds?: unknown;
  all?: unknown;
  /** ALL mode: the last id of the previous batch (`next`). */
  after?: unknown;
};

serveJson("admin-places-search", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  // ALL wins over the paste: it takes no input, so a stray paste alongside
  // it can only be leftover state from the last run.
  const all = bodyRes.body.all === true;
  const googlePlaceIds = Array.isArray(bodyRes.body.googlePlaceIds)
    ? [
      ...new Set(
        bodyRes.body.googlePlaceIds
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter((id) => id.length >= 18),
      ),
    ].slice(0, 250)
    : [];
  // No input, no read: an empty body never meant "some places".
  if (!all && googlePlaceIds.length === 0) {
    return json({ ok: false, error: "googlePlaceIds or all is required" }, 400);
  }
  const limit =
    typeof bodyRes.body.limit === "number" && Number.isInteger(bodyRes.body.limit)
      ? Math.min(Math.max(bodyRes.body.limit, 1), 250)
      : Math.min(googlePlaceIds.length, 250);

  return searchPlaces(admin, { all, googlePlaceIds, limit, after: bodyRes.body.after });
});
