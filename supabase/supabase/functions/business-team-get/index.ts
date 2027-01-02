// Supabase Edge Function — business-team-get
//
// MESITA-3120, MESITA-6944. A place's team for the Team card: the owner, the
// editors, the viewers and (for the owner and Mesita staff) the open invites
// with the role each becomes. Any member may read it.
// A team is one place's (MESITA-7554).
//
// Body: { place_id: uuid }
// Response: { ok: true, role, members: [{ id, name, email, role, live,
//   expires_at, me }], invites: [{ id, email, role, created_at }] }
//   invites is [] for an editor or viewer, and holds only invites still open
//   (not accepted or revoked, under 14 days). 400 bad place_id · 404
//   not_found (no access) · 500 a read or an email lookup failed.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessPlace } from "../_shared/business/place-door.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { readTeam } from "../_shared/business/team-read.ts";

serveJson("business-team-get", async (req) => {
  const ctx = await requireBusinessPlace(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, placeId } = ctx;

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  const team = await readTeam(admin, placeId, { userId: user.id, withInvites: canManage(access.role) });
  if ("error" in team) return json({ ok: false, error: team.error }, 500);

  return json({ ok: true, role: access.role, members: team.members, invites: team.invites });
});
