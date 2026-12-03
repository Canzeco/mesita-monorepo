// Supabase Edge Function — consumer-pay-place-name-get
//
// MESITA-3526: the Pay QR door. A signed-out guest who scans a table QR
// lands on sign-in with `?next=/pay?place=<id>`; this read lets that screen
// say "Sign in to pay at <name>". Public (no session yet) and deliberately
// narrow: it returns the place's name and nothing else, never whether the
// place takes payments. The anon client reads profiles, so the same RLS
// that gates the public catalog decides which places have a name here; an
// unknown or hidden place answers name: null, not a 404.
//
// Body: { place_id: uuid }
// Response: { ok: true, name: string | null }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { anonClient } from "../_shared/core/auth.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readPlaces } from "../_shared/places/place-read.ts";

serveJson("consumer-pay-place-name-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const { data, error } = await readPlaces(anonClient(env), "name")
    .eq("id", placeId)
    .maybeSingle();
  if (error) return json({ ok: false, error: error.message }, 500);

  const name = typeof data?.name === "string" && data.name.trim() ? data.name.trim() : null;
  return json({ ok: true, name });
});
