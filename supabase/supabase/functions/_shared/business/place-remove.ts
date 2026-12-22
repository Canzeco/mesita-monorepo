// The work of business-place-remove (MESITA-7447, MESITA-7554): the body, its
// checks and answers are in that function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { isUuid } from "../places/place-id.ts";
import { canManage, ownerOnly, placeAccess } from "./place-access.ts";
import { recordTeamChange } from "./team-audit.ts";

const FN = "business-place-remove";
const FAILED = "Nothing changed. Try again.";
/** The write itself failed to answer: it may have been done. */
const UNSURE = "We could not confirm this. Reload before trying again.";

export async function removePlace(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const { place_id: placeId, action } = body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a uuid" }, 400);
  if (action !== "close" && action !== "cancel") return json({ ok: false, code: "bad_action", error: "Unknown action" }, 400);
  let d: { ok: boolean; code: string; owed_cents?: number; currency?: string; commerce?: string };
  let wrote = false;
  let role: string;
  try {
    const access = await placeAccess(admin, user, placeId);
    if (!access) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
    if (!canManage(access.role)) return ownerOnly();
    role = access.role;
    // Staff act for the owner; the owner must still be the owner in the write.
    const owner = await admin.from("place_members").select("consumer_id").eq("place_id", placeId).eq("role", "owner").is("revoked_at", null).maybeSingle();
    if (owner.error) throw new Error(`place_members: ${owner.error.message}`);
    const ownerId = (owner.data as { consumer_id: string } | null)?.consumer_id;
    if (!ownerId) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);

    wrote = true;
    const { data, error } = await admin.rpc("place_close", {
      p_place_id: placeId, p_owner: ownerId, p_action: action, p_livemode: paymentsLivemode(), p_by: user.emailLower ?? user.id,
    });
    if (error) return failWithRequestId(FN, UNSURE, new Error(error.message), { step: "close" });
    d = data as typeof d;
    if (!d.ok) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
  } catch (err) {
    return failWithRequestId(FN, wrote ? UNSURE : FAILED, err, { step: wrote ? "close" : "read" });
  }
  // Written: answers ok whatever happens to the ledger row (best effort).
  await recordTeamChange(admin, {
    source: FN, action: action === "close" ? "place_close" : "place_close_cancel", placeId, actorId: user.id, actorRole: role,
    target: { outcome: d.code, owed_cents: d.owed_cents ?? 0, commerce: d.commerce ?? null },
  }).catch((err) => console.error(`[${FN}] audit: ${err instanceof Error ? err.message : String(err)}`));
  return json({ ok: true, outcome: d.code, owed_cents: d.owed_cents ?? 0, currency: d.currency ?? null, commerce: d.commerce ?? null });
}
