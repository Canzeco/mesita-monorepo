// Supabase Edge Function — consumer-activity-track
//
// Social v1 (MESITA-2442): records one of the two events on a Mesita place.
// `went` ("I went") is refused for now (MESITA-2567): Social is liked and
// viewed only.
//
// Body: { kind: "saved" | "viewed", place_id: uuid, on?: boolean,
//         quiet?: boolean, anonymous_id?: uuid }
//   saved         on: true (default) upserts the row, on: false deletes it
//                 (unsave).
//   viewed        always an upsert; a re-open moves created_at forward so the
//                 feed shows the latest look, once per member × place.
//   quiet         saved only: a backfilled pre-Social save (the first sync in a
//                 browser, MESITA-2460) — the owner's Saved list reads it, the
//                 feed and place lines never do. A real tap writes quiet=false.
//                 A saved row that already shows keeps its time: saving it again
//                 moves nothing (MESITA-6190).
//   lat, lng      ignored (MESITA-6190): where the guest's device was is no
//                 longer stored, and nothing read it. An app from before
//                 may still send them.
//   anonymous_id  viewed with no session only (MESITA-5524): the visitor's
//                 session id, made on their device. Business Views reads
//                 "Anonymous user · 4F2A91" from it, and a reopen of the place
//                 inside 30 minutes is the same view. Ignored with a session.
// Response: { ok: true, kind, on, enriching? }
//   enriching     viewed only: the place is mid-Enrich after this view
//                 (MESITA-2952), so the open profile can show the Enriching
//                 tag the page loaded without.
//
// Refusals: 400 kind not saved | viewed, or place_id not a Mesita id; 401
// `sign_in_required` for a signed-out `saved`; 404 "That place isn't
// available" (no such place row); 500 on a failed write. The test guest's
// view is not recorded and their save is quiet (MESITA-4931).
// A Google-only card (`g:<id>`) is refused (400): it is not a place row yet,
// so nothing records it. Recording never checks
// visibility: a member without Instagram still saves; nobody sees it
// (place_activity_visible decides that at read time).
//
// A VIEW COUNTS TOWARD ENRICH (Pato, MESITA-2642: "a profile views counter
// in the background, and when it surpasses a certain amount we automatically
// enrich the place"). A `viewed` also goes through applyPlaceRequest: each
// signed-in guest counts once per place (place_request_apply), and reaching
// the Rebuild schedule (or retrying a failed first build, MESITA-6926) starts
// the same Render run admin Rebuild starts. It
// replaced the guest vote (consumer-web-request-place, retired). A failure
// here never fails the view.
//
// A VIEW ALSO DRIVES UPDATE (Pato, MESITA-2997: "every 10 visits, 20, 30 we
// update the place"). The count keeps going after Enrich; each new view that
// lands it on a multiple of "Update every N views" (updateEveryViews) runs
// the same Google Update the admin Update runs (Google factuals into
// places and place_google), in the background after the answer.
//
// A SIGNED-OUT OPEN IS A VIEW WITH NO PERSON (Pato, 2026-11-18, MESITA-4326:
// "anonymous users must not be created in the database at all … the only
// thing anonymous must act on is views"; "counts only"). With no session a
// `viewed` writes one place_events row with no consumer: Business Views and
// the Stats box count it and the log lists it as "Anonymous user"
// (MESITA-4678); the Social feed and the person card never show it. Signed-out views are capped per address and place
// an hour (limit anonymous_views_per_address_place_hour, MESITA-6190); past it a view is not counted. It is not an Enrich/Update vote (applyPlaceRequest): those runs
// cost money and a signed-out count is too easy to inflate. Anything else
// with no session is 401.
//
// A SIGNED-OUT VIEW MAY SAY WHERE IT CAME FROM (MESITA-7684): body `source`,
// kept only when it is `google` (the tag on the link Commerce › Google hands
// a place), and only on the row's insert. Anyone can send it: the count it
// feeds is unverified.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { callerAddress, limitHashKey, limitSubjectHash } from "../_shared/core/limits.ts";
import { isActivityKind, isMesitaPlaceId } from "../_shared/social/place-activity.ts";
import { type ActivityBody, recordActivity } from "../_shared/social/activity-record.ts";

serveJson("consumer-activity-track", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, testGuest } = ctx;

  const bodyRes = await readJson<ActivityBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { kind, place_id: placeId } = bodyRes.body;
  if (!isActivityKind(kind)) {
    return json({ ok: false, error: "kind must be saved or viewed" }, 400);
  }
  if (!isMesitaPlaceId(placeId)) {
    return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  }
  if (!user && kind !== "viewed") {
    return json({ ok: false, error: "Sign in to save places", code: "sign_in_required" }, 401);
  }
  // A signed-out view is capped per address and place an hour (MESITA-6190).
  const address = user ? null : callerAddress(req);
  const viewSubject = address ? await limitSubjectHash(limitHashKey(), `view:${address}:${placeId}`) : null;
  return await recordActivity({ admin, user, testGuest, viewSubject }, { kind, placeId, body: bodyRes.body });
});
