// List or unlist a place (places.state active ↔ paused) — the body behind admin-place-listed-set (web-admin lists) and business-place-listed-set
// (web-business, the place page), MESITA-3104. Both doors open with
// requireAdminRequest (super_admins); the EF name is the caller.

import {
  json,
  readJson,
  readPlaceIdAlias } from "../core/http.ts";
import { readAdminPlace } from "./admin-place.ts";
import { anonymousReviews } from "./anonymous-reviews.ts";
import { writePlace } from "./place-doc.ts";
import { isPlaceDeleted, isPlaceListed } from "./place-state.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";
import { requireAdminRequest } from "../core/request.ts";

/** Where an unlist lands — outside the visible set, and reversible. */
const UNLISTED_STATE = "paused";
/** Where a re-list lands. */
const LISTED_STATE = "active";

/** The reply, as business-place-get answers it: no reviewer name or photo (MESITA-4905). */
function withAnonymousReviews(place: unknown) {
  const p = place as Record<string, unknown>;
  return { ...p, google_reviews: anonymousReviews(p.google_reviews) };
}

type Body = { placeId?: unknown; projectId?: unknown; listed?: unknown };

export async function handleSetPlaceListed(req: Request, source: string): Promise<Response> {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const placeId = readPlaceIdAlias(body);
  if (!placeId) return json({ ok: false, error: "placeId is required" }, 400);
  if (typeof body.listed !== "boolean") {
    return json({ ok: false, error: "listed must be a boolean" }, 400);
  }
  const listed = body.listed;

  const { data: current, error: readCurrent } = await admin
    .from("places")
    .select("state:status, closed_at")
    .eq("id", placeId)
    .maybeSingle();
  if (readCurrent) {
    return json({ ok: false, error: `state_read: ${readCurrent.message}` }, 500);
  }
  if (!current) return json({ ok: false, error: "Place not found" }, 404);

  const currentState = (current as { state: string | null }).state ?? "";
  const alreadyListed = isPlaceListed(currentState);

  // Already where the caller wants it — report success without a write, so a
  // double-click or a stale toggle is a no-op.
  if (alreadyListed === listed) {
    const readBack = await readAdminPlace(admin, placeId);
    if (!readBack.ok) return readBack.response;
    const place = withAnonymousReviews(readBack.place);
    return json({ ok: true, listed, state: currentState, place });
  }

  // A deleted place never comes back through this toggle (MESITA-4909).
  if (listed && isPlaceDeleted(currentState)) {
    return json({ ok: false, code: "deleted", error: "This place was deleted. Enable can't bring it back." }, 409);
  }

  // MESITA-7097: a place Mesita closed stays hidden until it is reopened.
  if (listed && (current as { closed_at: string | null }).closed_at) {
    return json({ ok: false, code: "place_closed", error: "Mesita closed this place. Reopen it first, in Admin › Activations." }, 409);
  }

  const nextState = listed ? LISTED_STATE : UNLISTED_STATE;
  const updRes = await writePlace(admin, {
    mode: "update",
    id: placeId,
    patch: { state: nextState },
    select: "id",
    selectMode: "maybeSingle",
  });
  if (!updRes.ok) {
    return json({ ok: false, error: `state_update: ${updRes.error}` }, 500);
  }
  if (!updRes.row) return json({ ok: false, error: "Place not found" }, 404);

  console.log(
    JSON.stringify({
      event: "place_listing_changed",
      place: placeId,
      from: currentState,
      to: nextState,
      actor: user.email ?? user.id,
    }),
  );

  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId,
    actorUserId: user.id,
    source: source,
    detail: { action: listed ? "list" : "unlist", from: currentState, to: nextState },
  });

  const readBack = await readAdminPlace(admin, placeId);
  if (!readBack.ok) return readBack.response;
  const place = withAnonymousReviews(readBack.place);

  return json({ ok: true, listed, state: nextState, place });
}
