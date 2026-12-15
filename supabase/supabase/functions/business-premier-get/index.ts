// Supabase Edge Function — business-premier-get
//
// MESITA-3103. The place's Premier as its Business page shows it, for whoever
// runs the place or a super-admin: the level guests see now
// (places.boost_tier), the running and queued Upgrade days
// (place_manual_premier: bought by a guest or the owner, or given by Mesita)
// and the ad counts (premier_ad_counts).
//
// With genesis_premier_plans on (MESITA-5733) the owner also buys here: the
// caller's own open purchases at the place are settled first, and the read
// adds the plan running now, both plans with what the server would sell
// (the same quote consumer-premier-refill-get answers), the no-refunds line,
// and with `session_id` (Checkout's return, `?refill=`) what became of that
// purchase. The purchase itself starts at business-premier-start. One payment
// per purchase on Mesita's own Stripe account: no subscription, no invoice,
// no automatic renewal. Off, the read is the one from before.
//
// Body: { place_id: uuid, session_id?: string }
// Response: { ok, role, level: 0|1|2,
//             upgrades: [{ tier, starts_at, ends_at, origin: owner|guest|mesita }],
//             ads: { impressions, taps },
//             catalog: [{ tier, days, price_cents, currency }],  (MESITA-6246: Premier,
//               tier 1, as guests buy it, shown read-only)
//             -- genesis_premier_plans on:
//             plans: true,
//             plan: { tier: 1|2, ends_at } | null,
//             partner_codes: boolean,   (genesis_partners: the Partner code field shows)
//             packs: [{ tier, days, price_cents, currency, available, kind?, ends_at?,
//                       code?, notice?,        (code "owner_only" for an editor)
//                       with_code_cents? }],   (partner_codes on: the price with a valid code)
//             no_refund: { en, es },
//             purchase?: { status, line, tier, ends_at } | null,
//             -- premier_subscriptions on (MESITA-6473), whatever genesis_premier_plans says:
//             subscriptions: true,
//             subscription: { id, tier, status: active|past_due, renews, period_end,
//               price_cents, currency, payer: you|guest, can_toggle, can_turn_on,
//               upgrade: available|past_due|null } | null }
// Renewal: business-premier-renewal (MESITA-6468); card and invoices:
// business-premier-portal-start. Premier (tier 1) is the one plan sold; Max is
// retired (MESITA-6696, MESITA-6818), so packs quote tier 1 only.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { readPlacePremier } from "../_shared/premier/place-premier-read.ts";

serveJson("business-premier-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const sessionId = typeof bodyRes.body.session_id === "string" ? bodyRes.body.session_id : null;

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  return await readPlacePremier(admin, placeId, access.role, { user, sessionId });
});
