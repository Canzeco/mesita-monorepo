// Supabase Edge Function — business-invite-get
//
// MESITA-6944. What the join link in an invite email (business.mesita.ai/
// join/<invite id>) shows to the signed-in person who opened it. The invite
// itself is taken on sign-in by business-identity-get (place_invite_accept);
// the console calls that first, so an invite to this person's email is
// already a seat by the time this answers.
//
// Body: { invite_id: uuid }
// Response: { ok: true, state, place_id, place_name, role, email }
//   state  joined         this person holds a live seat on the place
//          other_account  the invite is open and was sent to another email
//          ended          accepted by someone else, cancelled or past 14 days
//   400 invite_id not a uuid · 404 not_found (no such invite, or its place
//   was deleted or is archived) · 500 a read failed
//
// `email` (the invited address) is answered only for other_account, so the
// page can say which account to use; the link was mailed to that address.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readPlaces } from "../_shared/places/place-read.ts";
import { isPlaceDeleted } from "../_shared/places/place-state.ts";
import { INVITE_DAYS } from "../_shared/business/place-invites.ts";

serveJson("business-invite-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const inviteId = bodyRes.body.invite_id;
  if (!isUuid(inviteId)) return json({ ok: false, error: "invite_id must be a uuid" }, 400);

  const inv = await admin.from("place_invites")
    .select("id, place_id, email, role, created_at, accepted_at, revoked_at").eq("id", inviteId).maybeSingle();
  if (inv.error) return json({ ok: false, error: inv.error.message }, 500);
  const invite = inv.data as
    | { place_id: string; email: string; role: string; created_at: string; accepted_at: string | null; revoked_at: string | null }
    | null;
  if (!invite) return json({ ok: false, code: "not_found", error: "Invite not found" }, 404);

  const [place, seat] = await Promise.all([
    readPlaces(admin, "id, name, state").eq("id", invite.place_id).maybeSingle() as unknown as PromiseLike<
      { data: { name?: string | null; state?: string | null } | null; error: { message: string } | null }
    >,
    admin.from("place_members").select("id").eq("place_id", invite.place_id).eq("consumer_id", user.id)
      .is("revoked_at", null).maybeSingle(),
  ]);
  if (place.error) return json({ ok: false, error: place.error.message }, 500);
  if (seat.error) return json({ ok: false, error: seat.error.message }, 500);
  if (!place.data || isPlaceDeleted(place.data.state)) return json({ ok: false, code: "not_found", error: "Invite not found" }, 404);

  const open = !invite.accepted_at && !invite.revoked_at &&
    Date.parse(invite.created_at) > Date.now() - INVITE_DAYS * 86_400_000;
  const state = seat.data ? "joined" : open && invite.email !== user.emailLower ? "other_account" : "ended";
  return json({
    ok: true,
    state,
    place_id: invite.place_id,
    place_name: place.data.name ?? null,
    role: invite.role,
    email: state === "other_account" ? invite.email : null,
  });
});
