// admin-web-delete-place · Delete is a soft delete (MESITA-5448): the place
// goes to `archived`, logged and recorded, and the AdminPlace reads back.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { readAdminPlace } from "./admin-place.ts";
import { writePlace } from "./place-doc.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";

/** The terminal state — reserved by admin-web-set-place-listed's own
 *  comment, never written by the listed toggle. */
const ARCHIVED_STATE = "archived";

/** Archive one place; a place already archived is answered without a write. */
export async function archivePlace(
  admin: SupabaseClient,
  user: AuthedUser,
  placeId: string,
): Promise<Response> {
  const { data: current, error: readCurrent } = await admin
    .from("places")
    .select("state")
    .eq("id", placeId)
    .maybeSingle();
  if (readCurrent) {
    return json({ ok: false, error: `state_read: ${readCurrent.message}` }, 500);
  }
  if (!current) return json({ ok: false, error: "Place not found" }, 404);

  const currentState = (current as { state: string | null }).state ?? "";

  // Already archived — report success without a write, so a double-click
  // cannot log a second archive event for the same place.
  if (currentState === ARCHIVED_STATE) {
    const readBack = await readAdminPlace(admin, placeId);
    if (!readBack.ok) return readBack.response;
    const place = readBack.place;
    return json({ ok: true, state: ARCHIVED_STATE, place });
  }

  const updRes = await writePlace(admin, {
    table: "places",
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
    source: "admin-web-delete-place",
    detail: { action: "archive", from: currentState },
  });

  const readBack = await readAdminPlace(admin, placeId);
  if (!readBack.ok) return readBack.response;
  const place = readBack.place;

  return json({ ok: true, state: ARCHIVED_STATE, place });
}
