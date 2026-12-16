// Supabase Edge Function — consumer-guarantor-link-get
//
// MESITA-7125: what a guarantor's link shows, before sign-in: who asks, for
// which place, and the text they are asked to sign. Public (no session yet):
// the link's 32 random bytes are the proof. A signed link keeps opening, so
// the guarantor can read again what they signed; it never says who signed.
//
// Body:     { key: string }
// Response: { ok: true, link: { state: "open" | "signed", place_name,
//             account_number, asked_by, terms_version, text, signed_at } }
// Errors:   bad_request 400 · gone 404 (replaced, unknown, or the owner's
//           signature no longer stands)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isGuarantorKey, readGuarantorLink } from "../_shared/business/guarantor.ts";

serveJson("consumer-guarantor-link-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { key } = bodyRes.body;
  if (!isGuarantorKey(key)) return json({ ok: false, code: "bad_request", error: "key must be a guarantor link's key" }, 400);
  try {
    return await readGuarantorLink(ctx.admin, key);
  } catch (err) {
    return failWithRequestId("consumer-guarantor-link-get", "Couldn't open the link. Try again.", err);
  }
});
