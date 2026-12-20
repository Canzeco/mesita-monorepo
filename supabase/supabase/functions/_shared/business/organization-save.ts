// The work of business-organization-set (MESITA-7443, MESITA-7469): the body,
// its checks and answers are in that function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { organizationPlaceIds, organizationRole, readOrganization } from "./organizations.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-set";
const FAILED = "Nothing was saved. Try again.";

export async function saveOrganization(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const id = body.organization_id;
  if (!isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) return json({ ok: false, code: "bad_name", error: "The name needs 1 to 80 characters" }, 400);
  try {
    const [organization, held] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
    const role = organization ? await organizationRole(admin, user, organization, held) : null;
    if (!organization || !role) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    if (role !== "owner" && role !== "superadmin") return json({ ok: false, code: "owner_only", error: "Only the organization's owner can do this" }, 403);
    const { error } = await admin.from("organizations").update({ name, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return failWithRequestId(FN, FAILED, error, { step: "save" });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
  await recordOrganizationChange(admin, { source: FN, action: "organization_update", actorId: user.id, organizationId: id, target: { name } });
  return json({ ok: true, organization_id: id });
}
