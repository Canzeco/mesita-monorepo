// Supabase Edge Function — business-bid-list
//
// MESITA-6542 (Bids 1), MESITA-6544 (Monitor › Bids): the bids guests sent to
// one place. Any member of the place reads it. Behind the `bids` flag: off,
// 404 not_available. Each bid carries its status as this place reads it
// (Live · Paid, bonus pending · Completed · Expired · Cancelled · Failed ·
// Taken by another place), the falling bonus now, what the place nets and
// Mesita's fee as they are charged (MESITA-7595: money_config.collect_fee off,
// fee_cents 0 and place_cents the whole price; on, 10% and 90%; a won bid
// reads its own charge), whether its full credit fits the place's room now, how many
// places it was sent to, its timeline (sent · accepted · bonus · ended) and
// the guest: first name, last initial and photo when they chose to show
// their profile, else "Private guest".
//
// Body: { place_id: uuid, scope?: "live" | "full" (default),
//   before?: { created_at, id } (the `next` of the page before),
//   period?: 7d|30d|90d|all (MESITA-6861: week|month from older builds; MESITA-6754: History and stats; default all) }
// can_accept (MESITA-6771, MESITA-6944): whether this caller may Accept (the
// owner, an editor or Mesita staff, canEdit); false for a viewer, and the apps
// grey Accept. The list itself stays open to every member.
// Response, scope "live" (the menu badge and the 5 s poll):
//   { ok: true, scope: "live", can_accept, currency (the place's, lower case: MESITA-6773),
//     place_credit: { available_cents, limit_cents } | null,
//     accounts (how many Commerce accounts the place has had, MESITA-7160; 0 with no bid), live: [bid] }
// Response, scope "full" (the page): the same plus
//   history: [bid] (ended bids, newest first, 50 a page), next: cursor | null,
//   stats: { live, sent, ended, accepted, received_cents, credit_cents, bonus_cents }
// bid: { id, status, status_label, amount_cents, currency, bonus_bps,
//   bonus_cents, credit_cents, place_cents, fee_cents, give_cents, created_at, expires_at,
//   seconds_left, accepted_at, bonus_available_at, fits, places_count,
//   timeline: [{ key: sent | accepted | bonus | ended, at }],
//   account: { id, number, stripe_account_id } | null (the Commerce account it was sent on),
//   guest: { private: true, label } | { private: false, name, avatar_url } }
// Who is bidding (MESITA-7776): on a live bid, for a caller who can accept and
// a guest with Show my profile on, guest also carries
//   facts_private (true: the guest's privacy is Private, SQL's
//     consumer_social_level, and the three below are null and were not read),
//   instagram (the username, only when Social would show it: SQL's
//     place_shown_handle; never a follower count), visits and spent_cents
//     (the bills they paid AT THIS PLACE and their total net of refunds, as
//     Activity › Customers counts them, in one read for every guest; null
//     when that read failed).
// A viewer's answer is the one above. Never the guest's age, sex, phone or email.
// Refusals: 400 invalid · 401 · 403 google_only · 404 not_found | not_available

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { listPlaceBids, parseBidListBody } from "../_shared/wallet/bids.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";
import { periodSince } from "../_shared/business/monitor-period.ts";

serveJson("business-bid-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  const opts = parseBidListBody(bodyRes.body);
  if (!opts.ok) return json({ ok: false, code: "invalid", field: opts.field, error: opts.error }, 400);

  // MESITA-6754: the period starts on the place's own calendar.
  let since: Date | null = null;
  if (opts.period !== "all") {
    const place = await readBoostPlace(admin, placeId);
    if (!place.ok) return json({ ok: false, error: place.error }, 500);
    since = periodSince(opts.period, place.place?.timezone, new Date());
  }
  return await listPlaceBids(admin, placeId, { scope: opts.scope, before: opts.before, since, canAccept: canEdit(access.role) });
});
