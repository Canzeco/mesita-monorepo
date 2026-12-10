// Supabase Edge Function — business-notifications-set
//
// MESITA-6552. Business › General › Notifications: a member of a place's
// team flips one of their own phone notification switches for that place
// (New bid · Voucher sold · Table request · Payout sent or failed). The
// switches are the member's own seat (place_members.notify); the events and
// their defaults are _shared/business/team-push.ts. Owner and editor alike;
// Mesita staff hold no seat, so there is nothing to set (409 no_seat).
//
// Body: { place_id: uuid, switches: { "<event>": boolean, … } }
//   Unknown events and non-boolean values are dropped; nothing valid is 400.
// Response: { ok: true, notifications: { "<event>": boolean, … } }, every
//   event, as the card draws them.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { mergeTeamSwitches, teamSwitchPatch } from "../_shared/business/team-push.ts";

serveJson("business-notifications-set", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const patch = teamSwitchPatch(bodyRes.body.switches);
  if (!patch) return json({ ok: false, code: "bad_switches", error: "switches must name at least one event as true or false" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!access.manager) {
    return json({ ok: false, code: "no_seat", error: "Only someone on the place's team has notifications here" }, 409);
  }

  // The caller's own seat only: user.id from the JWT, never from the body.
  const merged = await mergeTeamSwitches(admin, placeId, user.id, patch);
  if (merged.ok) return json({ ok: true, notifications: merged.switches });
  if (merged.reason === "no_seat") {
    return json({ ok: false, code: "no_seat", error: "Only someone on the place's team has notifications here" }, 409);
  }
  return failWithRequestId(
    "business-notifications-set",
    "Your notifications could not be saved. Try again.",
    merged.error,
    { place_id: placeId, step: merged.reason },
  );
});
