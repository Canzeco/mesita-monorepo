// Supabase Edge Function — consumer-saved-addresses-list
//
// The signed-in guest's saved addresses (MESITA-6914), oldest first: the
// Saved rows of the phone's Location window, on every device.
//
// Body: {} (ignored). Response: { ok: true, addresses: SavedAddressWire[] }
// ({ id, kind, line, lat, lng }, at most 8); 500 with a request_id.
// Reads only the caller's own rows: the consumer id is the JWT's user id.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { listSavedAddresses } from "../_shared/consumers/saved-addresses.ts";

const FN = "consumer-saved-addresses-list";

serveJson("consumer-saved-addresses-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listSavedAddresses({ admin: ctx.admin, consumerId: ctx.user.id, fn: FN });
});
