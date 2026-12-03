// Supabase Edge Function — consumer-web-update-profile
//
// Authenticated. The consumer writes their own onboarding details (name, sex,
// birthday, avatar). Auto-creates the consumer row on first call so
// onboarding works even if the user hasn't hit /qr yet to trigger
// consumer-web-get-profile's lazy create.
//
// Self-contained: the consumer door verifies the JWT; own DB writes via the service role.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import type { UpdateProfileBody } from "../_shared/consumers/update-profile-fields.ts";
import { updateProfile } from "../_shared/consumers/profile-update.ts";

serveJson("consumer-web-update-profile", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<UpdateProfileBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await updateProfile(ctx, bodyRes.body);
});
