// Supabase Edge Function — business-organization-place-move
//
// MESITA-7469, MESITA-7477. An owner moves one place to another person. The
// person is named by the email they sign in with, and nothing changes until
// they accept, which they can from 24 hours after the offer. Then the place
// is theirs, in their own organization: everyone who had a seat there loses
// it, open invites and requests end, and the place stops selling credit until
// the new owner confirms its Stripe account and signs (the triggers of
// MESITA-7108). Guests keep spending what they hold, and what they held at
// that moment is kept in place_owner_changes.
//
// Body: { place_id: uuid, action, email?: string, owed_cents?: integer,
//         currency?: string }
//   "offer"   the place's owner, to `email`. Replaces an earlier offer; ends
//             by itself after 30 days. Refused while guests hold credit there.
//             Two emails: to that person, and to the owner (where Cancel is).
//   "cancel"  the owner.
//   "accept" | "decline"  the person it was offered to, signed in with that
//             email. `owed_cents` and `currency` are the guest credit the
//             Accept dialog showed; without them the accept goes through at
//             what is true now. The old owner is emailed, and on accept each
//             person whose seat ended.
// Response: { ok: true }; an offer adds `email_sent`, an accept adds
//   `already` (true: it was theirs before this call), `owed_cents`, `currency`.
//   Once the change is written the answer is ok: a ledger or email failure is
//   only logged.
//   400 bad_place_id | bad_action | bad_email | yourself
//   404 not_found (no such place, or not its owner)
//   409 closing (the place is being taken out)
//     | no_offer (cancelled, never made, or made to another email)
//     | expired (theirs, over 30 days old)
//     | too_soon (under 24 hours old; `opens_at`)
//     | credit (offer: guests hold credit or money is moving; `owed_cents`, `currency`)
//     | in_flight (accept: a payment is on its way)
//     | changed (accept: more credit or another currency than shown; `owed_cents`, `currency`)
//   429 too_many (the owner's 11th offer in 24 hours)
//   500 with a request_id: "We could not confirm this. Reload before trying
//     again." The change may or may not be written; the page reloads.
//
// Mesita staff move a place at once with business-owner-transfer.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { moveOrganizationPlace } from "../_shared/business/organization-place-move.ts";

serveJson("business-organization-place-move", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await moveOrganizationPlace(ctx, body.body) : body.response;
});
