// Supabase Edge Function — business-place-remove
//
// MESITA-7447, MESITA-7554. The owner (or Mesita staff for them) takes a place
// out of Mesita Business. Every seat and open invite there ends and the place
// can be claimed again. Commerce first (MESITA-7658): it leaves only with no
// Commerce account, a settled one, or an open one never signed that owes
// nothing. Otherwise it is Closing: it sells no new credit and takes no bids,
// guests spend what they hold, and the same "close" finishes it once its
// Commerce account ended and is settled.
//
// Body: { place_id: uuid, action: "close" | "cancel" }
// Response: { ok: true, outcome: "removed" | "closing" | "open", owed_cents,
//   currency, commerce } (commerce: the account's status while it keeps the
//   place, else null)
//   400 bad_action (or a bad id, no code) · 403 owner_only · 404 not_found ·
//   500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { removePlace } from "../_shared/business/place-remove.ts";

serveJson("business-place-remove", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await removePlace(ctx, body.body) : body.response;
});
