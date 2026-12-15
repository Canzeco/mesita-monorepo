// Supabase Edge Function — consumer-saved-address-save
//
// Adds, renames or removes one of the signed-in guest's saved addresses
// (MESITA-6914), from the phone's Location window and Save an address.
//
// Body: { op: "add", kind, line, lat, lng }
//     | { op: "rename", id, kind }   kind: home · work · hotel · other
//     | { op: "remove", id }
// Response: { ok: true, addresses }, the caller's list after the write
// ({ id, kind, line, lat, lng }, oldest first). `line` is trimmed, 1…400
// characters; lat/lng a valid point. Refusals: 400 { ok: false, error } for a
// bad op, missing id, kind, line or point; 409 `{ ok: false, code: "full" }`
// on a ninth address; 404 "No account found" (no consumer row); 500 with a
// request_id. A rename or remove of an id that is not the caller's changes
// nothing and still answers the list.
//
// Rows are the caller's own: the consumer id is the JWT's user id, never a
// body field (_shared/consumers/saved-addresses.ts).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { type SaveAddressBody, saveAddress } from "../_shared/consumers/saved-addresses.ts";

const FN = "consumer-saved-address-save";

serveJson("consumer-saved-address-save", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<SaveAddressBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await saveAddress({ admin: ctx.admin, consumerId: ctx.user.id, fn: FN }, bodyRes.body);
});
