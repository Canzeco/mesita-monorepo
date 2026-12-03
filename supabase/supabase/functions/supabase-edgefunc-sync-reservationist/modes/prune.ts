// supabase-edgefunc-sync-reservationist · mode "prune".
//
// Delete the agents that LEFT the fleet (MESITA-3986, MESITA-3988): a key that
// app_config.agents_config.agents still names but FLEET no longer has, or a
// workspace agent named "eleven-a<N> (…" whose key FLEET no longer has (a4,
// merged into a3 by MESITA-3974). It is deleted in ElevenLabs and any stored
// key dropped from agents_config. Every other agent in the workspace is left
// alone, and fleet tools are never deleted here. Run by hand.

import type { WorkspaceCtx } from "./context.ts";
import { elFetch } from "../el-client.ts";
import { json } from "../../_shared/core/http.ts";
import { FLEET } from "../../_shared/reservations/reservationist/index.ts";

/** Workspace agents named like a fleet agent ("eleven-a4 (es-mx) · …") whose
 *  key the fleet no longer has. `fleet` rewrites agents_config to the current
 *  keys, so a retired agent's id is often only findable by its name. */
export function retiredByName(
  listed: Array<{ agent_id?: string; name?: string }>,
  fleetKeys: string[],
): Array<{ key: string; id: string }> {
  const out: Array<{ key: string; id: string }> = [];
  for (const a of listed) {
    const m = /^eleven-(a\d+) \(/.exec(a.name ?? "");
    const id = a.agent_id?.trim();
    if (m && id && !fleetKeys.includes(m[1])) out.push({ key: m[1], id });
  }
  return out;
}

/** Keys agents_config still names that the fleet no longer has. */
export function retiredKeys(configured: Record<string, unknown>, fleetKeys: string[]): string[] {
  return Object.keys(configured).filter((k) => !fleetKeys.includes(k));
}

export async function prune(ctx: WorkspaceCtx): Promise<Response> {
  const { key, mode, configuredAgents, agentsConfig, saveAgentsConfig, listedAgents } = ctx;
  const fleetKeys = FLEET.map((a) => a.key);
  const retired = retiredKeys(configuredAgents, fleetKeys);
  const targets = new Map<string, string>(); // id → key
  for (const k of retired) {
    const id = configuredAgents[k]?.id?.trim();
    if (id) targets.set(id, k);
  }
  for (const r of retiredByName(listedAgents, fleetKeys)) targets.set(r.id, r.key);
  const deleted: Array<{ key: string; id: string | null; action: string }> = [];
  for (const k of retired) {
    if (!configuredAgents[k]?.id?.trim()) deleted.push({ key: k, id: null, action: "no id; key dropped" });
  }
  for (const [id, k] of targets) {
    const del = await elFetch(key, `/v1/convai/agents/${encodeURIComponent(id)}`, { method: "DELETE" });
    // Already gone (404) counts as done; anything else stops the run.
    if (!del.ok && !/HTTP 404/.test(del.error)) {
      return json({ ok: false, error: `delete agent ${k} (${id}): ${del.error}`, deleted }, 502);
    }
    deleted.push({ key: k, id, action: del.ok ? "deleted" : "already gone" });
  }
  if (retired.length > 0) {
    const agents = { ...configuredAgents };
    for (const k of retired) delete agents[k];
    const { error } = await saveAgentsConfig({ ...agentsConfig, agents });
    if (error) return json({ ok: false, error: `config_save: ${error.message}`, deleted }, 500);
  }
  const afterList = await elFetch(key, "/v1/convai/agents?page_size=100");
  const remaining = afterList.ok
    ? ((afterList.body as { agents?: Array<{ agent_id?: string; name?: string }> } | null)?.agents ?? [])
      .map((a) => ({ id: a.agent_id, name: a.name }))
    : null;
  return json({ ok: true, mode, deleted, remaining });
}
