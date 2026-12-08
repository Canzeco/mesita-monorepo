// business-place-create's gate and reply around handleCreatePlace
// (MESITA-5448): the owner's consumers row and the daily add limit before
// any Google spend; after a create, the add counts toward Enrich.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { ensureConsumer } from "./business-request.ts";
import { consumeDailyAddSlot, giveBackDailyAddSlot } from "../places/create-quota.ts";
import { applyPlaceRequest } from "../places/place-requests.ts";
import { type CreatedOk, type OpenLog, placeIdOf } from "../places/create-place-handler.ts";

const CALLER = "business-place-create";

export async function businessCreateGate(
  admin: SupabaseClient,
  user: AuthedUser,
  log: OpenLog,
): Promise<Response | { consumerId: string | null; addSlotRef: string }> {
  // An owner is a guest account: its consumers row first.
  const consumer = await ensureConsumer(admin, user);
  if (!consumer.ok) {
    await log({ outcome: "refused", code: consumer.code ?? `status_${consumer.status}` });
    return json({ ok: false, code: consumer.code, error: consumer.error }, consumer.status);
  }

  // The account's daily add limit (places_added_per_account_day), one count
  // with the Consumer App's free adds, taken BEFORE any Google spend.
  const slot = await consumeDailyAddSlot(admin, user.id);
  if (!slot.ok) {
    if (slot.refused) await log({ outcome: "refused", code: "quota" });
    else await log({ outcome: "failed", code: "quota_unavailable" });
    return slot.response;
  }
  return { consumerId: consumer.consumerId, addSlotRef: slot.ref };
}

/** MESITA-5896: a place the verdict refused is not an add; its slot goes back. */
export function businessVerdictRefused(admin: SupabaseClient, userId: string) {
  return (state: { addSlotRef: string }) => giveBackDailyAddSlot(admin, userId, state.addSlotRef);
}

/** ENRICH ON ADD (MESITA-3140): the adder is the place's first request; a
 *  failed count never fails the add. Then the 201. */
export function businessCreateReply(admin: SupabaseClient) {
  return async (created: CreatedOk, state: { consumerId: string | null }): Promise<Response> => {
    let enriching = false;
    const placeId = placeIdOf(created.place);
    if (placeId && state.consumerId) {
      const counted = await applyPlaceRequest(admin, { consumerId: state.consumerId, placeId, callerName: CALLER });
      if (counted.ok) enriching = counted.enriching;
      else console.error(`[${CALLER}] the add did not count toward Enrich: ${counted.error}`);
    }
    return json({ ok: true, created: true, enriching, place: created.place }, 201);
  };
}
