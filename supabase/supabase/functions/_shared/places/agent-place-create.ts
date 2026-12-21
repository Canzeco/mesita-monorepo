// internal-agent-place-create's core (MESITA-6272): an agent creates up to
// AGENT_CREATE_MAX places by Google place id with only the internal key, the
// same door internal-agent-enrich-start opened for Enrich. Each id runs the
// one create flow (handleCreatePlace) as admin-place-create does: an UNOWNED
// listing (no managers), with no on-open gate. A held id answers
// createMinimalPlace's 409 and is reported as skipped, never re-created.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, readJson } from "../core/http.ts";
import type { InternalRequest } from "../core/request.ts";
import { handleCreatePlace } from "./create-place-handler.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";
import { parseGooglePlaceId } from "./place-id.ts";

export const AGENT_CREATE_MAX = 4;
const SOURCE = "internal-agent-place-create";

type AgentCreated = { googlePlaceId: string; placeId: string | null };
type AgentSkipped = { googlePlaceId: string; status: number; reason: string };

/** 1..AGENT_CREATE_MAX Google place ids, trimmed and unique. */
export function agentCreateIds(v: unknown): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length === 0) return { ok: false, error: "googlePlaceIds must be a non-empty array" };
  const ids: string[] = [];
  for (const raw of v) {
    const id = parseGooglePlaceId(raw);
    if (!id) return { ok: false, error: "every googlePlaceId must be a non-empty string" };
    if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length > AGENT_CREATE_MAX) return { ok: false, error: `at most ${AGENT_CREATE_MAX} googlePlaceIds a call` };
  return { ok: true, ids };
}

/** One create, as admin-place-create runs it, minus the operator JWT and the on-open gate. */
async function createOne(admin: SupabaseClient, googlePlaceId: string): Promise<Response> {
  return await handleCreatePlace({ admin }, { googlePlaceId }, {
    callerName: SOURCE,
    gate: () => Promise.resolve(null),
    reply: (created) => Promise.resolve(json({ ok: true, place: created.place, enrichment: created.enrichment }, 201)),
  });
}

type Deps = { create?: (admin: SupabaseClient, googlePlaceId: string) => Promise<Response> };

/** After the door (requireInternalRequest, in the function's own index.ts):
 *  the body, one create per id, one operator event. */
export async function agentPlaceCreate(ctx: InternalRequest, req: Request, deps: Deps = {}): Promise<Response> {
  const { admin, callerName } = ctx;

  const bodyRes = await readJson<{ googlePlaceIds?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const parsed = agentCreateIds(bodyRes.body.googlePlaceIds);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400);

  const create = deps.create ?? createOne;
  const created: AgentCreated[] = [];
  const skipped: AgentSkipped[] = [];
  for (const googlePlaceId of parsed.ids) {
    const res = await create(admin, googlePlaceId);
    const body = await res.json().catch(() => ({})) as { place?: { id?: unknown }; code?: unknown; error?: unknown };
    if (res.status === 201) {
      created.push({ googlePlaceId, placeId: typeof body.place?.id === "string" ? body.place.id : null });
    } else {
      const reason = typeof body.code === "string"
        ? body.code
        : typeof body.error === "string"
        ? body.error
        : `status_${res.status}`;
      skipped.push({ googlePlaceId, status: res.status, reason });
    }
  }

  await recordAdminOperatorEvent(admin, {
    verb: "create",
    outcome: created.length > 0 ? "succeeded" : "failed",
    placeId: created.length === 1 ? created[0].placeId : null,
    actorUserId: null,
    source: SOURCE,
    detail: { agent: true, caller: callerName, created, skipped },
  });
  return json({ ok: true, created, skipped });
}
