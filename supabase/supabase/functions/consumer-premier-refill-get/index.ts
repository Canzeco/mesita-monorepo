// Supabase Edge Function — consumer-premier-refill-get
//
// MESITA-3168: a place's Premier as the place screen's Premier tab shows it —
// its level, the Refill days running and queued (who gave them: Mesita, a
// code, a guest), and the two Refill packs
// with what each would do now (`available`, `code`, `notice`). For a
// signed-in guest it first settles their own open purchases on this place
// with Stripe (paid → days added, expired → closed); with `session_id`
// (Checkout's return, `?refill=`) it says what happened to that purchase.
// Signed out, it is the read alone.
//
// `owner` (MESITA-3203) is who runs the place, for the sheet's ownership box:
// "you" (the caller holds a live seat), "other" (someone else owns it), "none".
// Never who: every guest reads this, so no name or email leaves here.
// A claimed place sells only to its owner (MESITA-5668): for everyone else
// both packs answer `available: false, code: "owner_only"`.
//
// Body: { place_id: uuid, session_id?: string }
// Response: { ok: true, level: 0 | 1 | 2, plans: boolean, signed_in: boolean,
//             owner: "none" | "you" | "other",
//             refill: [{ tier, starts_at, ends_at, source: "admin" | "code" | "purchase" }],
//             subscription: null  (always: a place never buys a plan,
//                          MESITA-5423; kept for older app builds),
//             packs: [{ tier, days, price_cents, currency, available, code?, notice?,
//                       kind?, ends_at? }],
//             no_refund: { en, es },
//             purchase?: { status, line, tier, ends_at } | null }
// no_refund (MESITA-5670) is money_config.checkout_copy.place_no_refund, the
// no-refunds line for what a place pays Mesita; its default with none stored.
// purchase.status: open · expired · paid · granted · refunded · refund_needed · disputed.
// With genesis_premier_plans on (MESITA-5703) each pack says what the server
// would sell now: `kind` (new · upgrade · renew), `price_cents` the amount it
// would charge (an upgrade's quote for the difference), `days` (an upgrade's
// Pro days turned into Max) and `ends_at`, the plan's end date after buying.
// `plans` is that flag, so the Upgrade page shows the place's current plan
// and only what can be bought next (MESITA-5747) even when every pack is
// refused; false, the page is the one from before.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readRefill } from "../_shared/premier/refill-read.ts";

serveJson("consumer-premier-refill-get", async (req) => {
  // A broken session is a 401, a suspended guest is refused; only no session reads as signed out (MESITA-6162).
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const sessionId = typeof bodyRes.body.session_id === "string" ? bodyRes.body.session_id : null;
  return await readRefill({ admin, user }, { placeId, sessionId });
});
