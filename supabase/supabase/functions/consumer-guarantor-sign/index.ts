// Supabase Edge Function — consumer-guarantor-sign
//
// MESITA-7125: a person signs a place's Commerce agreement as its guarantor. They
// are signed in to Mesita; the phone kept with the signature is the one they
// proved with a code, read from their account, never from the body. The
// signature keeps the typed legal name, the phone, the email if given, the
// text's version and sha256, the time, the IP and the user agent, and is never
// edited or deleted.
//
// Body:     { key: string, legal_name: string, email?: string | null,
//             terms_version: string }  (the version the person was shown)
// Response: { ok: true, replay, signed_at }  replay: they had already signed
// Errors:   bad_request, bad_name, bad_email 400 · gone 404 · needs_phone 409
//           (their account has no proven phone) · terms_changed 409 ·
//           already_signed 409 (by someone else)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isGuarantorKey, signAsGuarantor } from "../_shared/business/guarantor.ts";

serveJson("consumer-guarantor-sign", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to continue" });
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { key, legal_name: legalName, email, terms_version: termsVersion } = bodyRes.body;
  if (!isGuarantorKey(key) || typeof legalName !== "string" || typeof termsVersion !== "string" ||
    (email !== undefined && email !== null && typeof email !== "string")) {
    return json({ ok: false, code: "bad_request", error: "key, legal_name and terms_version are required" }, 400);
  }
  try {
    return await signAsGuarantor(ctx.admin, {
      key, legalName, termsVersion, email: typeof email === "string" ? email : null, userId: ctx.user.id, headers: req.headers,
    });
  } catch (err) {
    return failWithRequestId("consumer-guarantor-sign", "Couldn't save your signature. Try again.", err);
  }
});
