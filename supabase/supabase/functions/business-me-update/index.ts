// Supabase Edge Function — business-me-update
//
// Authenticated. Mesita Business's Account page changes the signed-in
// person's Business face (MESITA-7576): `first_name`, `last_name` and
// `avatar_url` (a business-avatars object of the caller's), in
// `business_profiles`, never the guest profile. Edition checks a typed name
// and a new photo; any other key is a 400 `field_not_writable`.
// Answer: { ok: true, profile }.
//
// Self-contained: the business door verifies the JWT; own DB writes via the service role.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { type BusinessProfileBody, updateBusinessProfile } from "../_shared/business/business-profile.ts";

const WRITABLE = new Set(["first_name", "last_name", "avatar_url"]);

serveJson("business-me-update", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<BusinessProfileBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const extra = Object.keys(bodyRes.body ?? {}).filter((k) => !WRITABLE.has(k));
  if (extra.length > 0) {
    return json({ ok: false, code: "field_not_writable", error: `Only first_name, last_name and avatar_url change here: ${extra.join(", ")}` }, 400);
  }
  return await updateBusinessProfile(ctx, bodyRes.body ?? {});
});
