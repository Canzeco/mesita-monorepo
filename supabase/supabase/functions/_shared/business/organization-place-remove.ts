// The work of business-organization-place-remove (MESITA-7447): the body, its
// checks and answers are in that function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { isUuid } from "../places/place-id.ts";
import { ownerOnly } from "./place-access.ts";
import { organizationPlaceIds, organizationRole, readOrganization } from "./organizations.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-place-remove";
const FAILED = "Nothing changed. Try again.";

export async function removeOrganizationPlace(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const { organization_id: id, place_id: placeId, action } = body;
  if (!isUuid(id) || !isUuid(placeId)) return json({ ok: false, error: "organization_id and place_id must be uuids" }, 400);
  if (action !== "close" && action !== "cancel") return json({ ok: false, code: "bad_action", error: "Unknown action" }, 400);
  try {
    const [organization, placeIds] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
    const role = organization ? await organizationRole(admin, user, organization, placeIds) : null;
    if (!organization || !role) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    // Staff act for the owner; the owner must still be the owner in the write.
    if (role !== "owner" && role !== "superadmin") return ownerOnly("Only the organization's owner can do this");

    const { data, error } = await admin.rpc("organization_place_close", {
      p_organization_id: id, p_place_id: placeId, p_owner: organization.owner_id, p_action: action,
      p_livemode: paymentsLivemode(), p_by: user.emailLower ?? user.id,
    });
    if (error) return failWithRequestId(FN, FAILED, error, { step: "close" });
    const d = data as { ok: boolean; code: string; owed_cents?: number; currency?: string };
    if (!d.ok) {
      return d.code === "not_found"
        ? json({ ok: false, code: "not_found", error: "Place not found" }, 404)
        : json({ ok: false, code: d.code, error: "The places changed. Reload and try again." }, 409);
    }
    await recordOrganizationChange(admin, {
      source: FN, action: action === "close" ? "organization_place_close" : "organization_place_cancel", actorId: user.id, organizationId: id,
      target: { closing_place_id: placeId, outcome: d.code, owed_cents: d.owed_cents ?? 0 },
    });
    return json({ ok: true, outcome: d.code, owed_cents: d.owed_cents ?? 0, currency: d.currency ?? null });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
}
