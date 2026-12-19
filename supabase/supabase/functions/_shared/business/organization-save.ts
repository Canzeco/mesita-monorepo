// The work of business-organization-set (MESITA-7443): the body, its checks and
// answers are in that function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { ensureConsumer } from "./business-request.ts";
import { organizationPlaceIds, organizationRole, readOrganization } from "./organizations.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-set";
const FAILED = "Nothing was saved. Try again.";

const REFUSED: Record<string, { status: number; error: string }> = {
  bad_name: { status: 400, error: "The name needs 1 to 80 characters" },
  not_found: { status: 404, error: "Organization not found" },
  not_yours: { status: 409, error: "You no longer own one of these places. Nothing was saved." },
  taken: { status: 409, error: "One of these places is already in an organization. Nothing was saved." },
  too_many: { status: 409, error: "You have too many organizations" },
  changed: { status: 409, error: "The team changed while you were here. Nothing was saved. Check it again." },
};

type Confirmed = { consumer_id: string; role: "editor" | "viewer" | null };

function readPeople(raw: unknown): Confirmed[] | null {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > 500) return null;
  const out: Confirmed[] = [];
  for (const p of raw as Record<string, unknown>[]) {
    const role = p?.role;
    if (!isUuid(p?.consumer_id) || !(role === "editor" || role === "viewer" || role === null)) return null;
    out.push({ consumer_id: p.consumer_id as string, role });
  }
  return new Set(out.map((p) => p.consumer_id)).size === out.length ? out : null;
}

/** Its owner deletes one that holds no place. */
async function deleteOrganization({ admin, user }: { admin: SupabaseClient; user: AuthedUser }, id: unknown): Promise<Response> {
  if (!isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);
  const { data, error } = await admin.rpc("organization_delete", { p_organization_id: id, p_owner: user.id });
  if (error) return failWithRequestId(FN, "Nothing was deleted. Try again.", error, { step: "delete" });
  const outcome = readOutcome(data);
  if (!outcome.ok) {
    return outcome.code === "has_places"
      ? json({ ok: false, code: "has_places", error: "Take its places out first" }, 409)
      : json({ ok: false, code: "not_found", error: REFUSED.not_found.error }, 404);
  }
  await recordOrganizationChange(admin, { source: FN, action: "organization_delete", actorId: user.id, organizationId: id, target: {} });
  return json({ ok: true });
}

export async function saveOrganization(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const id = body.organization_id ?? null;
  if (id !== null && !isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);
  if (body.delete === true) return await deleteOrganization({ admin, user }, id);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) return json({ ok: false, code: "bad_name", error: REFUSED.bad_name.error }, 400);
  const placeIds = body.place_ids ?? [];
  if (!Array.isArray(placeIds) || placeIds.length > 500 || !placeIds.every(isUuid)) {
    return json({ ok: false, error: "place_ids must be Mesita place ids" }, 400);
  }
  const people = readPeople(body.people);
  if (!people) return json({ ok: false, code: "bad_people", error: "people must name each person once, with a role or null" }, 400);

  let owner = user.id;
  if (id) {
    try {
      const [organization, held] = await Promise.all([readOrganization(admin, id as string), organizationPlaceIds(admin, id as string)]);
      const role = organization ? await organizationRole(admin, user, organization, held) : null;
      if (!organization || !role) return json({ ok: false, code: "not_found", error: REFUSED.not_found.error }, 404);
      const mayWrite = organization.owner_id === user.id || (role === "superadmin" && placeIds.length === 0);
      if (!mayWrite) return json({ ok: false, code: "owner_only", error: "Only the organization's owner can do this" }, 403);
      owner = organization.owner_id;
    } catch (err) {
      return failWithRequestId(FN, FAILED, err, { step: "read" });
    }
  } else {
    const consumer = await ensureConsumer(admin, user);
    if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);
  }

  const { data, error } = await admin.rpc("organization_save", {
    p_owner: owner,
    p_organization_id: id,
    p_name: name,
    p_place_ids: placeIds,
    p_people: people,
    p_by: user.emailLower ?? user.id,
  });
  if (error) return failWithRequestId(FN, FAILED, error, { step: "save" });
  const outcome = readOutcome(data);
  if (!outcome.ok) {
    const refused = REFUSED[outcome.code] ?? { status: 409, error: FAILED };
    return json({ ok: false, code: outcome.code, error: refused.error }, refused.status);
  }
  const organizationId = (data as { organization_id: string }).organization_id;
  await recordOrganizationChange(admin, {
    source: FN,
    action: id ? "organization_update" : "organization_create",
    actorId: user.id,
    organizationId,
    target: { name, place_ids: placeIds, people },
  });
  return json({ ok: true, organization_id: organizationId });
}
