// admin-place-delete · Delete is a soft delete (MESITA-5448): the place
// goes to `archived`, logged and recorded, and the AdminPlace reads back.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { readAdminPlace } from "./admin-place.ts";
import { writePlace, writePlaceSwitches } from "./place-doc.ts";
import { revokePlaceMembers } from "../business/place-managers.ts";
import { revokePlaceInvites } from "../business/place-invites.ts";
import { adminOffersStamp } from "../business/admin-offers.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";

/** The terminal state — reserved by admin-place-listed-set's own
 *  comment, never written by the listed toggle. */
const ARCHIVED_STATE = "archived";

/** An archived place loses its owners and its offers (MESITA-6184): the
 *  team's live rows and its open invites (MESITA-6604) are revoked and the
 *  voucher and pay switches go off, so nobody keeps managing, joins or sells
 *  through a deleted place. Idempotent. Returns an error response, or null
 *  when every step stood. */
export async function closeArchivedPlace(admin: SupabaseClient, user: AuthedUser, placeId: string): Promise<Response | null> {
  const nowIso = new Date().toISOString();
  const revoke = await revokePlaceMembers(admin, placeId, "place_archived", nowIso);
  if (revoke.error) {
    console.error(JSON.stringify({ event: "place_archive_revoke_failed", place: placeId, error: revoke.error.message }));
  }
  const invites = await revokePlaceInvites(admin, placeId, nowIso);
  if (invites.error) {
    console.error(JSON.stringify({ event: "place_archive_invites_failed", place: placeId, error: invites.error.message }));
  }
  const switches = await writePlaceSwitches(
    admin,
    placeId,
    adminOffersStamp({ placeId, vouchersOff: true, payOff: true, note: "Place archived" }, user.id, nowIso),
  );
  if (switches.error) {
    console.error(JSON.stringify({ event: "place_archive_offers_failed", place: placeId, error: switches.error.message }));
  }
  if (revoke.error || invites.error || switches.error) {
    return json({
      ok: false,
      error: `archived_but_owners_or_offers_remain: ${
        revoke.error?.message ?? invites.error?.message ?? switches.error?.message
      }`,
    }, 500);
  }
  return null;
}

/** Archive one place; a place already archived is answered without a write. */
export async function archivePlace(
  admin: SupabaseClient,
  user: AuthedUser,
  placeId: string,
): Promise<Response> {
  const { data: current, error: readCurrent } = await admin
    .from("places")
    .select("state:status")
    .eq("id", placeId)
    .maybeSingle();
  if (readCurrent) {
    return json({ ok: false, error: `state_read: ${readCurrent.message}` }, 500);
  }
  if (!current) return json({ ok: false, error: "Place not found" }, 404);

  const currentState = (current as { state: string | null }).state ?? "";

  // Already archived — report success without a write, so a double-click
  // cannot log a second archive event for the same place.
  // The owners and offers are closed again here: both steps are idempotent,
  // so a retry after a failed first close finishes the job.
  if (currentState === ARCHIVED_STATE) {
    const closed = await closeArchivedPlace(admin, user, placeId);
    if (closed) return closed;
    const readBack = await readAdminPlace(admin, placeId);
    if (!readBack.ok) return readBack.response;
    const place = readBack.place;
    return json({ ok: true, state: ARCHIVED_STATE, place });
  }

  const updRes = await writePlace(admin, {
    mode: "update",
    id: placeId,
    patch: { state: ARCHIVED_STATE },
    select: "id",
    selectMode: "maybeSingle",
  });
  if (!updRes.ok) {
    return json({ ok: false, error: `state_update: ${updRes.error}` }, 500);
  }
  if (!updRes.row) return json({ ok: false, error: "Place not found" }, 404);

  const closed = await closeArchivedPlace(admin, user, placeId);
  if (closed) return closed;

  console.log(
    JSON.stringify({
      event: "place_archived",
      place: placeId,
      from: currentState,
      to: ARCHIVED_STATE,
      actor: user.email ?? user.id,
    }),
  );

  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId,
    actorUserId: user.id,
    source: "admin-place-delete",
    detail: { action: "archive", from: currentState },
  });

  const readBack = await readAdminPlace(admin, placeId);
  if (!readBack.ok) return readBack.response;
  const place = readBack.place;

  return json({ ok: true, state: ARCHIVED_STATE, place });
}
