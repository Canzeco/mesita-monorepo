// business-place-create's gate and reply around handleCreatePlace
// (MESITA-5448): the owner's consumers row before any Google spend. Create
// itself starts the place's first build (MESITA-6926), so the reply says only
// whether it is still building. No daily add limit: an owner may add
// any number of places a day (MESITA-6308, Pato).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { ensureConsumer } from "./business-request.ts";
import type { CreatedOk, OpenLog } from "../places/create-place-handler.ts";

export async function businessCreateGate(
  admin: SupabaseClient,
  user: AuthedUser,
  log: OpenLog,
): Promise<Response | { consumerId: string | null }> {
  // An owner is a guest account: its consumers row first.
  const consumer = await ensureConsumer(admin, user);
  if (!consumer.ok) {
    await log({ outcome: "refused", code: consumer.code ?? `status_${consumer.status}` });
    return json({ ok: false, code: consumer.code, error: consumer.error }, consumer.status);
  }
  return { consumerId: consumer.consumerId };
}

/** The 201: `building` while the first build runs; the console waits on the
 *  place's state, then opens it. */
export function businessCreateReply(_admin: SupabaseClient) {
  return (created: CreatedOk, _state: { consumerId: string | null }): Promise<Response> =>
    Promise.resolve(json({ ok: true, created: true, building: created.enrichment.building, place: created.place }, 201));
}
