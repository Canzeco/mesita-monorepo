// The work of business-organization-handover (MESITA-7447): the body, its
// checks and answers are in that function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { checkSuperAdmin } from "../core/auth-super-admin.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { isUuid } from "../places/place-id.ts";
import { ownerOnly } from "./place-access.ts";
import { organizationPlaceIds, organizationRole, readOrganization } from "./organizations.ts";
import { sendHandoverEmail } from "./organization-emails.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-handover";
const FAILED = "Nothing changed. Try again.";
const ACTIONS = ["offer", "cancel", "accept", "decline", "assign"] as const;
type Action = (typeof ACTIONS)[number];

const REFUSED: Record<string, { status: number; error: string }> = {
  not_found: { status: 404, error: "Organization not found" },
  not_member: { status: 409, error: "The new owner must be on the team" },
  no_offer: { status: 409, error: "This offer was cancelled or has ended" },
  changed: { status: 409, error: "The places changed. Reload and try again." },
};

export async function handOverOrganization(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const { organization_id: id, consumer_id: toId } = body;
  const action = body.action as Action;
  if (!isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);
  if (!ACTIONS.includes(action)) return json({ ok: false, code: "bad_action", error: "Unknown action" }, 400);
  const names = action === "offer" || action === "assign";
  if (names && !isUuid(toId)) return json({ ok: false, error: "consumer_id must be a uuid" }, 400);

  try {
    const [organization, placeIds] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
    const role = organization ? await organizationRole(admin, user, organization, placeIds) : null;
    if (!organization || !role) return json({ ok: false, code: "not_found", error: REFUSED.not_found.error }, 404);
    if (action === "assign" && !(await checkSuperAdmin(admin, user))) return json({ ok: false, code: "staff_only", error: "Only Mesita can do this" }, 403);
    if ((action === "offer" || action === "cancel") && organization.owner_id !== user.id) return ownerOnly("Only the organization's owner can do this");

    const { data, error } = await admin.rpc("organization_handover", {
      p_organization_id: id, p_action: action, p_actor: user.id, p_to: names ? toId : null,
    });
    if (error) return failWithRequestId(FN, FAILED, error, { step: "handover" });
    const outcome = readOutcome(data);
    if (!outcome.ok) {
      const refused = REFUSED[outcome.code] ?? { status: 409, error: FAILED };
      return json({ ok: false, code: outcome.code, error: refused.error }, refused.status);
    }
    await recordOrganizationChange(admin, {
      source: FN, action: `organization_handover_${action}`, actorId: user.id, organizationId: id,
      target: { from: organization.owner_id, to: names ? toId : organization.handover_to, places: placeIds.length },
    });
    if (action === "offer") {
      await sendHandoverEmail(admin, {
        organizationId: id, organization: organization.name, from: user.emailLower ?? "The owner", toId: toId as string, placeId: placeIds[0],
      });
    }
    return json({ ok: true });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
}
