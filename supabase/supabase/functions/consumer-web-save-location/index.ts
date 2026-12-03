// Supabase Edge Function — consumer-web-save-location
//
// Writes one of the signed-in guest's saved pins (MESITA-2400). The consumer
// paints the change at once and writes it through here.
//
// Body: { op: "upsert", location: SavedLocationWire, front?: boolean }
//     | { op: "remove", id: string }
//   upsert   inserts the pin, or replaces the one with this id. A new pin
//            goes to the front of the list; an existing one moves there only
//            with `front: true` (a save or a re-confirm does, a backfill that
//            names a pin where it stands does not).
//   remove   deletes the pin; an unknown id is a no-op.
// Response: { ok: true, location? }, or 409 `{ ok: false, code: "full" }`
// when a ninth pin is inserted (the consumer evicts before it saves).
//
// Rows are the caller's own: the consumer id is the JWT's user id, never a
// body field, so a guest can only ever write under their own id.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { type SaveLocationBody, saveLocation } from "../_shared/consumers/saved-location-write.ts";

serveJson("consumer-web-save-location", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const consumerId = user.id;

  const bodyRes = await readJson<SaveLocationBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await saveLocation({ admin, consumerId }, bodyRes.body);
});
