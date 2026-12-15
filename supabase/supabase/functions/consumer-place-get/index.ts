// Supabase Edge Function — consumer-place-get
//
// Public. Returns a single place by id (uuid) or slug, plus the business
// authority info needed for the detail page (channels / hours / etc.).
// Request: POST { id?, slug? }: `id` wins when both are sent; a uuid is
// looked up as the id, anything else as the slug. A session is optional.
// The row reads through the service role with the guest-visible filter
// (`readPlaces(…, { guestVisible: true })`, MESITA-6247), not anon RLS.
// `place.can_upgrade` (MESITA-5694) is always true since MESITA-6931:
// anyone may buy Premier for any place; the field stays for the apps.
// `place.bids` (MESITA-6568) says whether the place screen shows Bid Credits.
// Answer: 200 { ok: true, place, tags }. Refusals: 400 { ok: false, error }
// for a missing id/slug or bad JSON; 404 "Place not found" (absent or not
// guest-visible); 500 { ok: false, error } when the read fails.
//
// Caller: consumer. Verb: get. Noun: place. (Per the new <caller>-<verb>-<noun>
// naming convention.)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { anonClient } from "../_shared/core/auth.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { getPlaceDetail } from "../_shared/places/place-detail.ts";

type Body = { id?: string; slug?: string };

serveJson("consumer-place-get", async (req) => {
  // The place row reads through the service role, guest-visible places only
  // (MESITA-6247); its tags through the anon client.
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const idOrSlug = (body.id ?? body.slug ?? "").toString().trim();
  if (!idOrSlug) {
    return json({ ok: false, error: "id or slug is required" }, 400);
  }

  const supabase = anonClient(env);
  const column = isUuid(idOrSlug) ? "id" : "slug";

  return await getPlaceDetail({ req, env, admin, supabase }, { column, idOrSlug });
});
