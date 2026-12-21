// Supabase Edge Function — business-me-get
//
// Authenticated. Mesita Business's Account page and menu read the signed-in
// person's Business face (MESITA-7576): their own first name, last name and
// photo in `business_profiles`, never the guest profile (Pato, 2026-12-20:
// "the only thing shared must be the auth token and nothing else"). Nulls
// until set; the console then shows Google's from the sign-in.
// Answer: { ok: true, profile: { first_name, last_name, avatar_url } }.
//
// Self-contained: the business door verifies the JWT; own reads via the service role.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { readBusinessProfile } from "../_shared/business/business-profile.ts";

serveJson("business-me-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const profile = await readBusinessProfile(ctx.admin, ctx.user.id);
  if ("error" in profile) return failWithRequestId("business-me-get", "Couldn't read your profile.", profile.error);
  return json({ ok: true, profile });
});
