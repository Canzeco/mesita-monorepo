// admin-place-delete · Delete is a soft delete (MESITA-5448): the place
// goes to `archived`, logged and recorded, and the AdminPlace reads back.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { readAdminPlace } from "./admin-place.ts";
import { writePlaceSwitches } from "./place-doc.ts";
import { adminOffersStamp } from "../business/admin-offers.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";

/** The terminal state — reserved by admin-place-listed-set's own
 *  comment, never written by the listed toggle. */
const ARCHIVED_STATE = "archived";

/** What `place_archive` answers (MESITA-6617). */
type ArchiveRpc = { ok: true; from: string | null; archived_now: boolean } | { ok: false; code: string };

/** An archived place loses its offers (MESITA-6184): the voucher and pay
 *  switches go off, so nobody sells through a deleted place. Its team and
 *  open invites are revoked inside `place_archive`, under the place lock.
 *  Idempotent. Returns an error response, or null when the write stood. */
async function closeArchivedPlace(admin: SupabaseClient, user: AuthedUser, placeId: string): Promise<Response | null> {
  const nowIso = new Date().toISOString();
  const switches = await writePlaceSwitches(
    admin,
    placeId,
    adminOffersStamp({ placeId, vouchersOff: true, payOff: true, note: "Place archived" }, user.id, nowIso),
  );
  if (switches.error) {
    console.error(JSON.stringify({ event: "place_archive_offers_failed", place: placeId, error: switches.error.message }));
    return json({ ok: false, error: `archived_but_offers_remain: ${switches.error.message}` }, 500);
  }
  return null;
}

/** Archive one place. `place_archive` takes the place lock that
 *  place_invite_accept takes (MESITA-6617), then archives the place and
 *  revokes its team and open invites in one transaction, so an invite
 *  accepted at the same moment cannot leave a live editor. A place already
 *  archived writes no status and logs no second event, but its team, invites
 *  and offers are closed again: every step is idempotent, so a retry after a
 *  failed first close finishes the job. */
export async function archivePlace(
  admin: SupabaseClient,
  user: AuthedUser,
  placeId: string,
): Promise<Response> {
  const { data, error } = await admin.rpc("place_archive", { p_place_id: placeId });
  if (error) {
    return json({ ok: false, error: `state_update: ${error.message}` }, 500);
  }
  const res = data as ArchiveRpc | null;
  if (!res?.ok) {
    if (res?.code === "not_found") return json({ ok: false, error: "Place not found" }, 404);
    // MESITA-7097: a place whose guests hold credit is never deleted.
    if (res?.code === "credit_owed") {
      return json({ ok: false, code: "credit_owed", error: "Guests still hold credit here, so it can't be deleted. Close it instead: it is hidden and sells nothing." }, 409);
    }
    // MESITA-7124: nor is a place that ever signed the Partner agreement, paid or not.
    if (res?.code === "credit_account_signed") {
      return json({ ok: false, code: "credit_account_signed", error: "This place signed the Partner agreement, so it is never deleted. Close it instead: it is hidden and sells nothing." }, 409);
    }
    return json({ ok: false, error: `state_update: ${res?.code ?? "no answer"}` }, 500);
  }

  const closed = await closeArchivedPlace(admin, user, placeId);
  if (closed) return closed;

  if (res.archived_now) {
    const currentState = res.from ?? "";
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
  }

  const readBack = await readAdminPlace(admin, placeId);
  if (!readBack.ok) return readBack.response;
  const place = readBack.place;

  return json({ ok: true, state: ARCHIVED_STATE, place });
}
