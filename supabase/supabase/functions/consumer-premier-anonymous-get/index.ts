// Supabase Edge Function — consumer-premier-anonymous-get
//
// MESITA-6904: the guest web's Upgrade page for a place, with no sign-in —
// what the place has now, the year of Premier the server sells and at what
// price, and Checkout's return (consumer-premier-anonymous-start opens the
// Checkout).
//   { place_id }             → the read of consumer-premier-refill-get for a
//                              reader with no session: { ok, level, plans,
//                              signed_in: false, owner: "none" | "other",
//                              refill, packs, no_refund, partner_codes }.
//                              A claimed place's pack reads available: false,
//                              code "owner_only". partner_codes: referral
//                              codes are on (the page shows its code field).
//   { place_id, session_id } → Checkout's return (`?refill=`): that purchase,
//                              if it was bought with no sign-in, is settled
//                              with Stripe first; the answer adds
//                              purchase: { status, line, tier, ends_at } | null.
//                              The Checkout's id is the capability.
//   { place_id, partner_code, list_cents? } → a referral code checked while
//                              the visitor types it: consumer-partner-code-check's
//                              answer for this place. One slot of
//                              partner_code_checks_per_session by a keyed hash
//                              of the address; no address is refused.
// 404 not_found: no such place. Never who owns it: no name or email leaves here.
//
// verify_jwt = true (the publishable key's JWT); no session is read.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { callerLimitSubject } from "../_shared/core/limits.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { answerPartnerCodeCheck } from "../_shared/partners/code.ts";
import { readRefill } from "../_shared/premier/refill-read.ts";

serveJson("consumer-premier-anonymous-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const placeId = body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  if (body.partner_code !== undefined && body.partner_code !== null) {
    const address = await callerLimitSubject(req, ctx.env, null);
    if (!address) return json({ ok: false, code: "address_unknown", error: "The code could not be checked" }, 400);
    return await answerPartnerCodeCheck(admin, { address }, { code: body.partner_code, list_cents: body.list_cents, place_id: placeId }, "consumer-premier-anonymous-get");
  }

  const sessionId = typeof body.session_id === "string" && body.session_id ? body.session_id : null;
  const res = await readRefill({ admin, user: null }, { placeId, sessionId, anonymousBuyer: true });
  if (!res.ok) return res;
  const view = await res.json() as Record<string, unknown>;
  return json({ ...view, partner_codes: await flagOn(admin, "genesis_partners").catch(() => false) });
});
