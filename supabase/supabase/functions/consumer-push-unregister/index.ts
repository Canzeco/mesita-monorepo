// Supabase Edge Function — consumer-push-unregister
//
// Drops this install only, for the guest in the session.
// Body: { install_id }   Answer: { ok: true } (also for an empty or over-80
// install_id, which deletes nothing); 500 { ok: false, error: "unavailable" }.
// A guest id in the body is ignored. The test guest has no row.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { deletePushToken } from "../_shared/consumers/push-tokens.ts";

serveJson("consumer-push-unregister", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, testGuest } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const installId = typeof bodyRes.body.install_id === "string" ? bodyRes.body.install_id.trim() : "";
  if (!installId || installId.length > 80 || testGuest) return json({ ok: true });
  const { error } = await deletePushToken(admin, user.id, installId);
  if (error) return json({ ok: false, error: "unavailable" }, 500);
  return json({ ok: true });
});
