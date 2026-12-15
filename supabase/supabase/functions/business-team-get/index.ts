// Supabase Edge Function — business-team-get
//
// MESITA-3120, MESITA-6944. A place's team for the Team card: the owner, the
// editors, the viewers and (for the owner and Mesita staff) the open invites
// with the role each becomes. Any member may read it.
// Teams are per place; there is no organization layer above places.
//
// Body: { place_id: uuid }
// Response: { ok: true, role, members: [{ id, name, email, role, live,
//   expires_at, me }], invites: [{ id, email, role, created_at }] }
//   invites is [] for an editor or viewer, and holds only invites still open
//   (not accepted or revoked, under 14 days). 400 bad place_id · 404
//   not_found (no access) · 500 a read or an email lookup failed.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { INVITE_DAYS } from "../_shared/business/place-invites.ts";
import { canManage, MANAGER_COLUMNS, type ManagerRow, requirePlaceAccess, shapeOwners } from "../_shared/business/place-access.ts";

const ROLE_ORDER: Record<string, number> = { owner: 0, editor: 1, viewer: 2 };

serveJson("business-team-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  const rows = await admin.from("place_members").select(MANAGER_COLUMNS).eq("place_id", placeId).is("revoked_at", null)
    .order("verified_at", { ascending: true });
  if (rows.error) return json({ ok: false, error: rows.error.message }, 500);
  const managers = (rows.data ?? []) as ManagerRow[];
  const { owners } = await shapeOwners(admin, managers, []);

  // Google emails come from auth (consumers rows carry none).
  const emails = new Map<string, string | null>();
  const lookups = await Promise.all(managers.map(async (m) => {
    const u = await admin.auth.admin.getUserById(m.consumer_id);
    if (!u.error) emails.set(m.consumer_id, u.data.user?.email ?? null);
    return u.error?.message ?? null;
  }));
  const lookupError = lookups.find((e) => e !== null);
  if (lookupError) return json({ ok: false, error: `member_email: ${lookupError}` }, 500);

  let invites: Array<{ id: string; email: string; role: "editor" | "viewer"; created_at: string }> = [];
  if (canManage(access.role)) {
    const inv = await admin.from("place_invites").select("id, email, role, created_at").eq("place_id", placeId)
      .is("accepted_at", null).is("revoked_at", null)
      .gt("created_at", new Date(Date.now() - INVITE_DAYS * 86_400_000).toISOString()).order("created_at", { ascending: true });
    if (inv.error) return json({ ok: false, error: inv.error.message }, 500);
    invites = (inv.data ?? []) as typeof invites;
  }

  const members = owners
    .map((o) => ({
      id: o.id,
      name: o.name,
      email: emails.get(o.consumer_id) ?? null,
      role: o.role,
      live: o.live,
      expires_at: o.expires_at,
      me: o.consumer_id === user.id,
    }))
    // The owner, then editors, then viewers; each group oldest first.
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);

  return json({ ok: true, role: access.role, members, invites });
});
