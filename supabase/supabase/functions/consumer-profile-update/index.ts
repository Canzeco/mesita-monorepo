// Supabase Edge Function — consumer-profile-update
//
// Authenticated. The consumer writes their own onboarding details (name, sex,
// birthday, avatar) and their language: `locale` is en | es-MX, or null
// to follow the device again; pt-BR, which older phone builds send, is stored
// as en (MESITA-7237); anything else is a 400 and writes nothing (MESITA-5707). Body (every key optional; an absent key is not touched):
// first_name, last_name, sex (male | female | other), birthday (YYYY-MM-DD),
// birth_year, avatar_url (a consumer-avatars URL of the caller's, null/""
// clears), phone, locale, use_instagram_photo, instagram_handle_shown,
// social_level, instagram_followers_emulated (test mode only). Refusals:
// 400 `field_not_writable` (plan, reservation cap, diamond), any
// `appear_anonymous` (retired), a bad field (`{ ok: false, error, code? }`),
// a name or photo Edition refuses, `no_handle`; 409 `handle_taken`; 429
// `photo_too_soon`; 500 with a requestId. Answer: { ok: true, consumer }.
// Auto-creates the consumer row on first call so
// onboarding works even if the user hasn't hit /qr yet to trigger
// consumer-profile-get's lazy create.
//
// Self-contained: the consumer door verifies the JWT; own DB writes via the service role.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import type { UpdateProfileBody } from "../_shared/consumers/update-profile-fields.ts";
import { updateProfile } from "../_shared/consumers/profile-update.ts";

serveJson("consumer-profile-update", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<UpdateProfileBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await updateProfile(ctx, bodyRes.body);
});
