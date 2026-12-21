// Supabase Edge Function — business-me-update
//
// Authenticated. Mesita Business's Account page changes the signed-in
// person's own name and photo (MESITA-7562): `first_name`, `last_name` and
// `avatar_url` (a consumer-avatars object of the caller's), nothing else.
// It runs the guest app's own save (`updateProfile`), so Edition checks a new
// name or photo and every refusal of consumer-profile-update holds; any other
// key is a 400 `field_not_writable`. Answer: { ok: true, consumer }.
//
// Self-contained: the consumer door verifies the JWT; own DB writes via the service role.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import type { UpdateProfileBody } from "../_shared/consumers/update-profile-fields.ts";
import { updateProfile } from "../_shared/consumers/profile-update.ts";

const WRITABLE = new Set(["first_name", "last_name", "avatar_url"]);

serveJson("business-me-update", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<UpdateProfileBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const extra = Object.keys(bodyRes.body ?? {}).filter((k) => !WRITABLE.has(k));
  if (extra.length > 0) {
    return json({ ok: false, code: "field_not_writable", error: `Only first_name, last_name and avatar_url change here: ${extra.join(", ")}` }, 400);
  }
  return await updateProfile(ctx, bodyRes.body);
});
