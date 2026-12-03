// business-web-create-place's gate and reply around handleCreatePlace
// (MESITA-5448): the owner's consumers row and the 24 h quota before any
// Google spend; after a create, the add counts toward Enrich.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { ensureConsumer } from "./business-request.ts";
import { consumeConsumerCreateQuota } from "../places/create-quota.ts";
import { normalizeEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { readAppConfig } from "../admin/write-config.ts";
import { applyPlaceRequest } from "../places/place-requests.ts";
import { type CreatedOk, type OpenLog, placeIdOf } from "../places/create-place-handler.ts";

const CALLER = "business-web-create-place";

export async function businessCreateGate(
  admin: SupabaseClient,
  user: AuthedUser,
  googlePlaceId: string,
  log: OpenLog,
): Promise<Response | { consumerId: string | null }> {
  // The quota counts per consumers row (an owner is a guest account).
  const consumer = await ensureConsumer(admin, user);
  if (!consumer.ok) {
    await log({ outcome: "refused", code: consumer.code ?? `status_${consumer.status}` });
    return json({ ok: false, code: consumer.code, error: consumer.error }, consumer.status);
  }

  const creation = await readAppConfig(admin, "enrichment_config", "enrichment_config_read");
  if (!creation.ok) return creation.response;
  const perDay = normalizeEnrichmentConfig(creation.row?.enrichment_config).enrichConsumerCreatesPerDay;

  // Metered BEFORE any Google spend (create-quota.ts has the rationale).
  const quota = await consumeConsumerCreateQuota(admin, user.id, googlePlaceId, CALLER, perDay);
  if (!quota.ok) {
    await log({ outcome: "refused", code: "quota" });
    return quota.response;
  }
  return { consumerId: consumer.consumerId };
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
