// Supabase Edge Function — business-place-get
//
// MESITA-3103. The place as the Business app's profile editor paints it: the
// same one read as admin's Single Place (`_shared/places/place-overview.ts`). Whoever
// runs the place (owner, editor or viewer) gets the profile; a super-admin also gets the internal
// fields (embedding, Enrich ladder, Profile Stats, owners and requests).
// Anyone else: 404.
//
// Body: { place_id: uuid }
// Response: { ok: true, role: "owner" | "editor" | "viewer" | "superadmin",
//             seat: "owner" | "editor" | "viewer" | null (the caller's own
//             seat, which staff may hold too; MESITA-7696),
//             place, profile,
//             manager: { method, expires_at, role } | null,
//             can_sell: boolean | null,
//             onboarding: { stripe_ready, credit_account_signed,
//                           has_approved_line, ever_approved_line },
//                           each boolean | null,
//             credit_decision, notifications }
//   400 place_id not a uuid · 404 not_found (no access) · the overview's own
//   status (404 / 500) when the place read fails.
//   ever_approved_line (MESITA-5865): a line was ever approved in this mode,
//               ended or not; the Business menu's gate is one-way and reads it.
//   place.scores is null for anyone but Mesita staff (MESITA-5466): only the
//   staff Admin page draws the Scores card, so owners no longer pay its reads.
//   onboarding (MESITA-5549): the three steps before a place sells credits,
//               derived from its rows in the payments Stripe mode, never
//               stored (_shared/business/onboarding-state.ts); a step is null
//               when its read failed.
//   credit_decision (MESITA-5737): the place's newest credit line request
//               Mesita approved or rejected that nobody who runs the place
//               has read yet ({ line_id, decision, usd_cents, local_cents,
//               currency, note, decided_at }), or null: the side menu's dot
//               and the notice on Credit or Onboard. Null too when its read
//               failed (no dot rather than no page).
//   can_sell (MESITA-3384) is onboarding.stripe_ready: the place's Stripe
//               account charges in the payments mode (stripeStateOf
//               "charging", the rule the voucher sale reads); false draws the
//               Connect nudge on Payments and its dot in the menu; null when
//               the read failed. It read Premier's mode until MESITA-5549.
//   notifications (MESITA-6552): the caller's own phone notification
//               switches for this place, { new_bid, voucher_sold,
//               table_request, payout } each boolean
//               (_shared/business/team-push.ts); null when the caller
//               holds no live seat (Mesita staff without one) and when the
//               read failed. Staff with a seat get theirs (MESITA-6589).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { buildPlaceOverview } from "../_shared/places/place-overview.ts";
import { readStaffScores } from "../_shared/places/staff-scores.ts";
import { anonymousReviews } from "../_shared/places/anonymous-reviews.ts";
import { readOnboardingState } from "../_shared/business/onboarding-state.ts";
import { startTimer } from "../_shared/core/timing.ts";
import { readUnreadDecision } from "../_shared/business/credit-lines.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { readTeamSwitches } from "../_shared/business/team-push.ts";

serveJson("business-place-get", async (req) => {
  const timer = startTimer("business-place-get");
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
  const [res, onboarding, scores, credit_decision, notifications] = await Promise.all([
    buildPlaceOverview(admin, placeId, { internal: access.role === "superadmin" }).then((r) => {
      timer.mark("overview");
      return r;
    }),
    readOnboardingState(admin, placeId),
    readStaffScores(admin, placeId, access.role, timer),
    readUnreadDecision(admin, placeId, paymentsLivemode()).catch((err) => {
      console.error(`[business-place-get] credit_decision: ${errorMessage(err)}`);
      return null;
    }),
    // MESITA-6552: the caller's own phone notification switches (General ›
    // Notifications). The caller's own live seat decides, not access.manager,
    // which is null for staff even when they hold a seat (MESITA-6589); no
    // seat or a failed read is null.
    readTeamSwitches(admin, placeId, user.id),
  ]);
  if (!res.ok) return json({ ok: false, error: res.error }, res.status);
  timer.log(placeId);

  return json({
    ok: true,
    role: access.role,
    seat: access.seat,
    // Reviews are anonymous here too (MESITA-3145, as for guests, MESITA-2916):
    // stars, comment and date; no reviewer name or photo reaches Business.
    place: {
      ...res.overview.place,
      google_reviews: anonymousReviews(res.overview.place.google_reviews),
      scores,
    },
    profile: res.overview.profile,
    manager: access.manager ? { method: access.manager.method, expires_at: access.manager.expires_at, role: access.manager.role } : null,
    can_sell: onboarding.stripe_ready,
    onboarding,
    credit_decision,
    notifications,
  });
});
