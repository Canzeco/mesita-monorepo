// Supabase Edge Function — business-place-leave
//
// MESITA-3103. The caller stops running a place: their own row is revoked.
// Settings › "Remove this place from my account". They can claim it again.
// An owner never leaves (MESITA-7469): every place is in its owner's
// organization, so they move it or take it out there (code take_out).
// transfer_first is still answered by place_member_leave and reached by no place.
//
// Body: { place_id: uuid }
// Response: { ok: true }   400 bad place_id · 409 transfer_first | take_out (its owner, and it is in an
//   organization: MESITA-7447) · 404
//   not_found (the caller holds no live seat) · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { recordTeamChange } from "../_shared/business/team-audit.ts";

serveJson("business-place-leave", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  // The role is only the audit row's label; the leave itself is the one
  // transaction below.
  const mine = await admin.from("place_members").select("role").eq("place_id", placeId).eq("consumer_id", user.id)
    .is("revoked_at", null).maybeSingle();
  const role = (mine.data as { role?: string } | null)?.role ?? "editor";

  // One transaction under the place lock (place_member_leave): the owner
  // check, the open invites and the revoke cannot interleave with an accept.
  const { data, error } = await admin.rpc("place_member_leave", { p_place_id: placeId, p_consumer_id: user.id });
  if (error) return failWithRequestId("business-place-leave", "We could not confirm this. Reload before trying again.", error, { step: "leave" });
  if (data === "transfer_first") {
    return json({ ok: false, code: "transfer_first", error: "Make someone else on the team the owner before you leave" }, 409);
  }
  if (data === "take_out") {
    return json({ ok: false, code: "take_out", error: "Take the place out on its Organization page" }, 409);
  }
  if (data !== "left") return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
  await recordTeamChange(admin, {
    source: "business-place-leave",
    action: "place_leave",
    placeId,
    actorId: user.id,
    actorRole: role,
    target: { member_id: user.id },
  });
  return json({ ok: true });
});
