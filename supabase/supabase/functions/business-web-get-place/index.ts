// Supabase Edge Function — business-web-get-place
//
// MESITA-3103. The place as the Business app's profile editor paints it: the
// same one read as admin's Single Place (`_shared/places/place-overview.ts`). Whoever
// runs the place gets the profile; a super-admin also gets the internal
// fields (embedding, Enrich ladder, Profile Stats, owners and requests).
// Anyone else: 404.
//
// Body: { place_id: uuid }
// Response: { ok: true, role: "owner" | "superadmin", place, profile,
//             manager: { method, expires_at, role } | null,
//             can_sell: boolean | null }
//   place.scores is null for anyone but Mesita staff (MESITA-5466): only the
//   staff Admin page draws the Scores card, so owners no longer pay its reads.  MESITA-3384: the place's Stripe account
//               charges in this server's mode (stripeStateOf "charging", the rule
//               the voucher sale reads); false draws the Connect nudge on
//               Payments and its dot in the menu; null when the read failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { buildPlaceOverview } from "../_shared/places/place-overview.ts";
import { loadPlaceScores } from "../_shared/places/place-scores.ts";
import { anonymousReviews } from "../_shared/places/anonymous-reviews.ts";
import { stripeStateByPlace } from "../_shared/business/payments.ts";
import { boostLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { startTimer } from "../_shared/core/timing.ts";

/** Who gets the Profile Stats card's scores (MESITA-5466): Mesita staff only,
 *  the one caller whose screen (Admin › ScoresCard) draws them. Change this
 *  one line if an owner-facing card ever needs them. */
function seesScores(role: string): boolean {
  return role === "superadmin";
}

serveJson("business-web-get-place", async (req) => {
  const timer = startTimer("business-web-get-place");
  const ctx = await requireBusinessRequest(req);
  timer.mark("auth");
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  timer.mark("access");
  if (access instanceof Response) return access;

  // Everything starts together (MESITA-5466); these used to wait for each
  // other. Promise.all handles every input, so an early 404/500 from the
  // overview leaves no unhandled rejection.
  const [res, stripe, scores] = await Promise.all([
    buildPlaceOverview(admin, placeId, { internal: access.role === "superadmin" }).then((r) => {
      timer.mark("overview");
      return r;
    }),
    stripeStateByPlace(admin, [placeId], boostLivemode()),
    seesScores(access.role)
      ? loadPlaceScores(admin, placeId)
        .catch((err) => {
          console.error("[business-web-get-place] scores:", err);
          return null;
        })
        .then((s) => {
          timer.mark("scores");
          return s;
        })
      : Promise.resolve(null),
  ]);
  if (!res.ok) return json({ ok: false, error: res.error }, res.status);
  timer.log(placeId);

  return json({
    ok: true,
    role: access.role,
    // Reviews are anonymous here too (MESITA-3145, as for guests, MESITA-2916):
    // stars, comment and date; no reviewer name or photo reaches Business.
    place: {
      ...res.overview.place,
      google_reviews: anonymousReviews(res.overview.place.google_reviews),
      scores,
    },
    profile: res.overview.profile,
    manager: access.manager ? { method: access.manager.method, expires_at: access.manager.expires_at, role: access.manager.role } : null,
    can_sell: stripe ? stripe.get(placeId) === "charging" : null,
  });
});
