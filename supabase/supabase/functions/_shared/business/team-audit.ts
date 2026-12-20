// A place's team changes leave a record (MESITA-6156): who (actor id + role),
// what (transfer, remove, role change, invite, resend, leave) and to whom. One row on the operator
// ledger; best effort, a ledger miss never fails the change.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";

type TeamAction =
  | "owner_transfer"
  | "member_remove"
  | "member_role"
  | "invite_cancel"
  | "editor_invite"
  | "invite_resend"
  | "place_leave";

/** An organization's changes (MESITA-7443) on the same ledger: the row names
 *  no place, its detail names the organization. */
export async function recordOrganizationChange(
  admin: SupabaseClient,
  rec: {
    source: string;
    action:
      | "organization_create"
      | "organization_update"
      | "organization_role"
      | "organization_remove"
      | "organization_invite"
      | "organization_invite_cancel"
      | "organization_logo"
      | "organization_join_accept"
      | "organization_join_decline"
      | "organization_place_move_offer"
      | "organization_place_move_cancel"
      | "organization_place_move_accept"
      | "organization_place_move_decline"
      | "organization_place_close"
      | "organization_place_cancel";
    actorId: string;
    /** Null: the change is to one place (its id is in `target`). */
    organizationId: string | null;
    target: Record<string, unknown>;
  },
): Promise<void> {
  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    actorUserId: rec.actorId,
    source: rec.source,
    detail: { action: rec.action, organization_id: rec.organizationId, ...rec.target },
  });
}

export async function recordTeamChange(
  admin: SupabaseClient,
  rec: {
    source: string;
    action: TeamAction;
    placeId: string;
    actorId: string;
    actorRole: string;
    target?: Record<string, unknown>;
  },
): Promise<void> {
  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId: rec.placeId,
    actorUserId: rec.actorId,
    source: rec.source,
    detail: { action: rec.action, actor_role: rec.actorRole, ...(rec.target ?? {}) },
  });
}
