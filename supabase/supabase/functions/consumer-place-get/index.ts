// Supabase Edge Function — consumer-place-get
//
// Public. Returns a single place by id (uuid) or slug, plus the business
// authority info needed for the detail page (channels / hours / etc.).
// Anon-readable but the places RLS policy still gates which rows ship.
// `place.can_upgrade` (MESITA-5694) says whether this viewer may buy an
// Upgrade here, by the purchase gate's own rule; the owner is never named.
// `place.bids` (MESITA-6568) says whether the place screen shows Bid Credits.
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
