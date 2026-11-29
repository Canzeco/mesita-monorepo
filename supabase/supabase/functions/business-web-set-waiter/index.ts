// Supabase Edge Function — business-web-set-waiter
//
// MESITA-5218: a place's waiter codes, each a waiter's name and a 6-digit code
// Mesita makes at random (the owner never picks one, so no 123456). The waiter
// types only the code; the bill carries its name. The owner and Mesita staff only.
//
// Body: { place_id, action: "add", name }
//     | { place_id, action: "new_code" | "remove", waiter_id }
// Response: { ok: true, waiter?: { id, name, code } }
//   400 bad_request · 403 · 404 gone · 409 name_taken (a live code has that name)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/http.ts";
import { requireBusinessRequest } from "../_shared/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/place-access.ts";
import { isUuid } from "../_shared/place-id.ts";
import { mintWaiterCode, mintWaiterKey, readWaiterName, WAITER_NAME_MAX } from "../_shared/waiter-code.ts";

const ACTIONS = ["add", "new_code", "remove"];
/** A place's codes: enough for any floor, few enough to read. */
const MAX_CODES = 50;

serveJson("business-web-set-waiter", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, action, waiter_id: waiterId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (typeof action !== "string" || !ACTIONS.includes(action)) return json({ ok: false, error: "Unknown action" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  const now = new Date().toISOString();
  const stamp = { updated_at: now, updated_by: user.id };
  const live = await admin.from("place_waiters").select("id, name, code").eq("place_id", placeId).is("removed_at", null);
  if (live.error) return json({ ok: false, error: `place_waiters: ${live.error.message}` }, 500);
  const rows = (live.data ?? []) as { id: string; name: string; code: string | null }[];
  // A code nobody else in the place has: the code alone picks the waiter.
  const freshCode = () => {
    const taken = new Set(rows.map((r) => r.code));
    let code: string;
    do code = mintWaiterCode(); while (taken.has(code));
    return code;
  };

  if (action === "add") {
    const name = readWaiterName(bodyRes.body.name);
    if (!name) return json({ ok: false, code: "bad_request", error: `Type a name, up to ${WAITER_NAME_MAX} characters.` }, 400);
    if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      return json({ ok: false, code: "name_taken", error: `${name} already has a code.` }, 409);
    }
    if (rows.length >= MAX_CODES) return json({ ok: false, code: "bad_request", error: `A place has up to ${MAX_CODES} codes.` }, 400);
    const code = freshCode();
    const { data, error } = await admin.from("place_waiters")
      .insert({ place_id: placeId, name, code, lookup_hash: mintWaiterKey(), ...stamp }).select("id").single();
    if (error) {
      if (error.code === "23505") return json({ ok: false, code: "name_taken", error: `${name} already has a code.` }, 409);
      return json({ ok: false, error: `place_waiters: ${error.message}` }, 500);
    }
    return json({ ok: true, waiter: { id: (data as { id: string }).id, name, code } });
  }

  const row = isUuid(waiterId) ? rows.find((r) => r.id === waiterId) : undefined;
  if (!row) return json({ ok: false, code: "gone", error: "That code is gone. Reload the page." }, 404);

  if (action === "remove") {
    // Its bills keep the name; its phones stop at their next call (the key goes).
    const { error } = await admin.from("place_waiters")
      .update({ removed_at: now, lookup_hash: null, code: null, ...stamp }).eq("id", row.id).is("removed_at", null);
    if (error) return json({ ok: false, error: `place_waiters: ${error.message}` }, 500);
    return json({ ok: true });
  }

  // A new code ends the last, and every phone signed in with it.
  const code = freshCode();
  const { error } = await admin.from("place_waiters")
    .update({ code, lookup_hash: mintWaiterKey(), ...stamp }).eq("id", row.id).is("removed_at", null);
  if (error) return json({ ok: false, error: `place_waiters: ${error.message}` }, 500);
  return json({ ok: true, waiter: { id: row.id, name: row.name, code } });
});
