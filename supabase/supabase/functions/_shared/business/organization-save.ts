// The work of business-organization-set (MESITA-7443, MESITA-7469): the body,
// its checks and answers are in that function's header. The one TypeScript
// writer of public.organizations: organization-logo.ts saves through it too.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { runInBackground } from "../core/background.ts";
import { organizationPlaceIds, organizationRole, type OrganizationRow, readOrganization } from "./organizations.ts";
import { dropLogo } from "./organization-logo-file.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-set";
const FAILED = "Nothing was saved. Try again.";

/** The organization, when the caller is its owner or Mesita staff; else the refusal. Throws on a failed read. */
export async function ownedOrganization(admin: SupabaseClient, user: AuthedUser, id: string): Promise<OrganizationRow | Response> {
  const [organization, held] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
  const role = organization ? await organizationRole(admin, user, organization, held) : null;
  if (!organization || !role) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
  if (role !== "owner" && role !== "superadmin") return json({ ok: false, code: "owner_only", error: "Only the organization's owner can do this" }, 403);
  return organization;
}

export async function writeOrganization(admin: SupabaseClient, id: string, patch: { name?: string; named_at?: string; logo?: string | null }) {
  return await admin.from("organizations").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
}

export async function saveOrganization(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const id = body.organization_id;
  if (!isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);
  const clearsLogo = "logo" in body;
  if (clearsLogo && (body.logo !== null || "name" in body)) {
    return json({ ok: false, code: "bad_logo", error: "logo can only be removed here, on its own" }, 400);
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!clearsLogo && (!name || name.length > 80)) return json({ ok: false, code: "bad_name", error: "The name needs 1 to 80 characters" }, 400);
  // Saving a name marks it named, even an unchanged one: the sign-up step asked and was answered (MESITA-7552).
  const patch = clearsLogo ? { logo: null } : { name, named_at: new Date().toISOString() };
  let before: string | null = null;
  try {
    const organization = await ownedOrganization(admin, user, id);
    if (organization instanceof Response) return organization;
    before = organization.logo;
    const { error } = await writeOrganization(admin, id, patch);
    if (error) return failWithRequestId(FN, FAILED, error, { step: "save" });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
  if (clearsLogo) runInBackground(dropLogo(admin, id, before));
  await recordOrganizationChange(admin, { source: FN, action: "organization_update", actorId: user.id, organizationId: id, target: patch });
  return json({ ok: true, organization_id: id });
}
