// business-verification-decide's decision (MESITA-5448): revoke a manager,
// or approve / reject a pending request. One RPC decides it and writes the
// audit row, note included, in the same transaction (MESITA-6170).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { VERIFICATION_DAYS } from "./place-verification.ts";
import { decideVerificationRpc } from "./place-managers.ts";

/** One checked decision by a super-admin. Answers `{ ok: true, role }` on an
 *  approval (the role the guest now holds: "editor" when the place already had
 *  an owner) and `{ ok: true, successor_id }` on a revoke (who now owns the
 *  place when the owner was revoked). */
export async function decideVerification(
  admin: SupabaseClient,
  user: { id: string; emailLower: string | null },
  input: {
    decision: "approve" | "reject" | "revoke";
    requestId: string;
    managerId: string;
    successorId?: string | null;
    note: string | null;
  },
): Promise<Response> {
  const revoke = input.decision === "revoke";
  const { data, error } = await decideVerificationRpc(admin, {
    decision: input.decision,
    requestId: revoke ? null : input.requestId,
    managerId: revoke ? input.managerId : null,
    successorId: revoke ? input.successorId ?? null : null,
    reviewer: user.emailLower,
    note: input.note,
    actorUserId: user.id,
    days: VERIFICATION_DAYS,
  });
  if (error) return json({ ok: false, error: error.message }, 500);

  const outcome = readOutcome(data);
  if (!outcome.ok) {
    if (outcome.code === "not_found") return json({ ok: false, error: "Not found or already revoked" }, 404);
    if (outcome.code === "bad_successor") {
      return json({ ok: false, code: "bad_successor", error: "The new owner must be a live editor of this place" }, 400);
    }
    return json({ ok: false, code: "not_pending", error: "This request was already decided" }, 409);
  }
  const d = data as { role?: string | null; successor_id?: string | null };
  if (input.decision === "approve") return json({ ok: true, role: d.role ?? null });
  if (revoke) return json({ ok: true, successor_id: d.successor_id ?? null });
  return json({ ok: true });
}
