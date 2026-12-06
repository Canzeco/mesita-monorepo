// Supabase Edge Function — admin-consumer-reinstate
//
// MESITA-4899, Admin › Security: ends one suspension. The guest's count of
// closed tickets starts over from now.
//
// Body: { suspension_id }
// Response: { ok: true } · 400 bad_request · 404 gone (none, or already ended)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { recordAdminOperatorEvent } from "../_shared/places/admin-operator-events.ts";
import { isUuid } from "../_shared/places/place-id.ts";

serveJson("admin-consumer-reinstate", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const id = bodyRes.body.suspension_id;
  if (!isUuid(id)) return json({ ok: false, code: "bad_request", error: "suspension_id must be an id" }, 400);
  const { data, error } = await ctx.admin.from("consumer_suspensions")
    .update({ reinstated_at: new Date().toISOString(), reinstated_by: ctx.user.id })
    .eq("id", id).is("reinstated_at", null).select("id").maybeSingle();
  if (error) return json({ ok: false, error: `consumer_suspensions: ${error.message}` }, 500);
  if (!data) return json({ ok: false, code: "gone", error: "That suspension already ended." }, 404);
  console.log("guest_reinstated", JSON.stringify({ suspension_id: id, user_id: ctx.user.id }));
  await recordAdminOperatorEvent(ctx.admin, {
    verb: "update",
    outcome: "succeeded",
    actorUserId: ctx.user.id,
    source: "admin-consumer-reinstate",
    detail: { action: "guest_reinstate", kind: "guest_reinstate", suspension_id: id },
  });
  return json({ ok: true });
});
