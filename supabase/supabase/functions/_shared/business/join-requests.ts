// The work of business-join-request-decide (MESITA-7447, MESITA-7554): the
// body, its checks and answers are in that function's header.
//
// Someone who proved they work at a place that already has an owner asks to
// join its team. The place's owner (or Mesita staff) lets them in with a role,
// or turns them down. A team is one place's, so the seat is on that place only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { canManage, ownerOnly, placeAccess } from "./place-access.ts";
import { sendJoinAcceptedEmail } from "./place-emails.ts";
import { recordTeamChange } from "./team-audit.ts";

const FN = "business-join-request-decide";
const FAILED = "Couldn't answer the request. Try again.";
const GONE = "This request was already answered or has ended";

export async function decideJoinRequest(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const { request_id: requestId, role, action } = body;
  if (!isUuid(requestId)) return json({ ok: false, error: "request_id must be a uuid" }, 400);
  if (action !== "accept" && action !== "decline") return json({ ok: false, code: "bad_action", error: "Unknown action" }, 400);
  const accept = action === "accept";
  if (accept && role !== "editor" && role !== "viewer") return json({ ok: false, code: "bad_role", error: "role must be editor or viewer" }, 400);
  try {
    const asked = await admin.from("place_join_requests").select("place_id").eq("id", requestId).maybeSingle();
    if (asked.error) throw new Error(`place_join_requests: ${asked.error.message}`);
    const placeId = (asked.data as { place_id: string } | null)?.place_id;
    const access = placeId ? await placeAccess(admin, user, placeId) : null;
    if (!placeId || !access) return json({ ok: false, code: "not_found", error: GONE }, 404);
    if (!canManage(access.role)) return ownerOnly();

    const { data, error } = await admin.rpc("place_join_decide", {
      p_place_id: placeId,
      p_request_id: requestId,
      p_role: accept ? role : null,
      p_actor: user.id,
      p_by: user.emailLower ?? user.id,
    });
    if (error) return failWithRequestId(FN, FAILED, error, { step: "join_decide" });
    const outcome = readOutcome(data);
    if (!outcome.ok) return json({ ok: false, code: "not_found", error: GONE }, 404);

    // Written: the ledger row and the email are best effort.
    const consumerId = (data as { consumer_id: string }).consumer_id;
    await recordTeamChange(admin, {
      source: FN, action: accept ? "join_accept" : "join_decline", placeId, actorId: user.id, actorRole: access.role,
      target: { request_id: requestId, consumer_id: consumerId, role: accept ? role : null },
    }).catch((err) => console.error(`[${FN}] audit: ${err instanceof Error ? err.message : String(err)}`));
    if (accept) await sendJoinAcceptedEmail(admin, { requestId, consumerId, placeId });
    return json({ ok: true });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
}
