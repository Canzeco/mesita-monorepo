// business-verification-decide's decision (MESITA-5448): revoke a manager,
// or approve / reject a pending request. One RPC decides it and writes the
// audit row, note included, in the same transaction (MESITA-6170).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { VERIFICATION_DAYS } from "./place-verification.ts";
import { decideVerificationRpc } from "./place-managers.ts";
import { sendJoinAskEmail } from "./organization-emails.ts";
import { upgradeFunnel } from "../premier/upgrade-funnel.ts";

/** MESITA-6467: an approval that made the guest the owner writes
 *  claim_verified on their open upgrade flow for the place (found by user and
 *  place). Best effort: a failed read or step never undoes the approval. */
async function upgradeClaimVerified(admin: SupabaseClient, requestId: string): Promise<void> {
  const row = await requestPair(admin, requestId);
  if (row) await upgradeFunnel(admin).verified(row.consumerId, row.placeId);
}

/** Who asked, and for which place; null (logged) when the read failed. */
async function requestPair(admin: SupabaseClient, requestId: string): Promise<{ consumerId: string; placeId: string } | null> {
  const { data, error } = await admin.from("place_verification_requests").select("consumer_id, place_id").eq("id", requestId).maybeSingle();
  if (error || !data) {
    console.error("[verification-decide] request read failed", JSON.stringify({ request_id: requestId, error: error?.message ?? "missing" }));
    return null;
  }
  const row = data as { consumer_id: string; place_id: string };
  return { consumerId: row.consumer_id, placeId: row.place_id };
}

/** One checked decision by a super-admin. Answers `{ ok: true, role }` on an
 *  approval (the role the guest now holds), `{ ok: true, role: null, ask }`
 *  when the place already had an owner, who is asked (MESITA-7447), and `{ ok: true, successor_id }` on a revoke (who now owns the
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
  const d = data as { role?: string | null; ask?: string | null; successor_id?: string | null };
  if (input.decision === "approve") {
    if (d.role === "owner") await upgradeClaimVerified(admin, input.requestId);
    // MESITA-7447: the place has an owner, so the approval asks them instead.
    if (d.ask) {
      if (d.ask === "waiting") await sendJoinAskEmail(admin, await requestPair(admin, input.requestId));
      return json({ ok: true, role: null, ask: d.ask });
    }
    return json({ ok: true, role: d.role ?? null });
  }
  if (revoke) return json({ ok: true, successor_id: d.successor_id ?? null });
  return json({ ok: true });
}
