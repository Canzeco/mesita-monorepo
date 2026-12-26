// internal-reservationist-sync · mode "fleet".
//
// Make the two live agents (a1, a3) match _shared/reservations/reservationist/ on EVERY run:
// upsert the six tools, then push each agent's name, first message, prompt,
// tools, settings (voice, LLM, ASR, turn, conversation) and guardrails
// (platform_settings.guardrails, MESITA-4136; platform_settings.overrides,
// MESITA-7159) onto its Main
// branch, read it back, and store the repo hash in
// agents_config.agents.<key>.hash. A console edit is overwritten by the next
// run and shows up as drift in mode "inspect" until then.

import { failedVerification, type WorkspaceCtx } from "./context.ts";
import {
  type AgentShape,
  elFetch,
  ensureVoice,
  resolveMainBranchId,
  upsertTool,
  type VersionedAgentShape,
} from "../el-client.ts";
import { json } from "../../../../core/http.ts";
import {
  agentConversationConfig,
  agentHash,
  allowsCallLength,
  CLIENT_OVERRIDES,
  FLEET,
  GUARDRAILS,
  guardrailsDrift,
  toolConfigs,
} from "../../index.ts";
import { TTS, TTS_VOICE_NAME } from "../../settings.ts";

const TOOL_SECRET_NAME = "mesita_agent_tool_secret";

/** The workspace secret `name` holds `value`: created, or updated in place. */
async function ensureWorkspaceSecret(
  key: string,
  name: string,
  value: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const listed = await elFetch(key, "/v1/convai/secrets");
  if (!listed.ok) return { ok: false, error: listed.error };
  const rows = (listed.body as { secrets?: Array<{ secret_id?: string; name?: string }> } | null)?.secrets ?? [];
  const existing = rows.find((r) => r.name === name && r.secret_id)?.secret_id;
  if (existing) {
    const upd = await elFetch(key, `/v1/convai/secrets/${encodeURIComponent(existing)}`, {
      method: "PATCH",
      body: { type: "update", name, value },
    });
    return upd.ok ? { ok: true, id: existing } : { ok: false, error: upd.error };
  }
  const crt = await elFetch(key, "/v1/convai/secrets", { method: "POST", body: { type: "new", name, value } });
  if (!crt.ok) return { ok: false, error: crt.error };
  const id = (crt.body as { secret_id?: string } | null)?.secret_id;
  return id ? { ok: true, id } : { ok: false, error: "secret created but no secret_id" };
}

export async function fleet(ctx: WorkspaceCtx): Promise<Response> {
  const { key, mode, env, agentsConfig, configuredAgents, toolIdByName, toolSecret, listedAgents, saveAgentsConfig } =
    ctx;

  // 0 · The tool secret lives in the workspace's secret store; the tools point
  // at it by id, so the value is never written into a tool config.
  const secret = await ensureWorkspaceSecret(key, TOOL_SECRET_NAME, toolSecret);
  if (!secret.ok) return json({ ok: false, error: `tool secret: ${secret.error}` }, 502);

  // 1 · The eight webhook tools.
  const toolReport: Array<{ name: string; id: string; action: string }> = [];
  for (const def of toolConfigs(env.url, env.anonKey, { secret_id: secret.id })) {
    const up = await upsertTool(key, toolIdByName, def.name, def.config);
    if (!up.ok) return json({ ok: false, error: `tool ${def.name}: ${up.error}` }, 502);
    toolIdByName.set(def.name, up.id);
    toolReport.push({ name: def.name, id: up.id, action: up.action });
  }

  // A rerun adopts agents by exact name even if a previous config write failed.
  const agentIdByName = new Map<string, string>();
  for (const a of listedAgents) if (a.agent_id && a.name) agentIdByName.set(a.name, a.agent_id);

  // 1b · Mesita's voice is in the workspace before any agent names it (MESITA-4624).
  const voice = await ensureVoice(key, TTS.voice_id, TTS_VOICE_NAME);
  if (!voice.ok) return json({ ok: false, error: voice.error }, 502);

  // 2 · Each agent, whole.
  const agentsOut: Record<string, { id: string; name: string; hash: string }> = {};
  const agentReport: Array<Record<string, unknown>> = [];
  for (const spec of FLEET) {
    const toolIds = spec.toolNames.map((n) => toolIdByName.get(n)).filter((v): v is string => !!v);
    const conversationConfig = agentConversationConfig(spec, toolIds);
    const hash = await agentHash(spec.prompt, spec.firstMessage);
    let id = configuredAgents[spec.key]?.id?.trim() || agentIdByName.get(spec.name) || null;

    if (id) {
      const before = await elFetch(key, `/v1/convai/agents/${encodeURIComponent(id)}`);
      // Only a 404 means the agent is gone (deleted in the console): create below.
      // Any other failed read is not proof, so it never makes a second copy.
      if (!before.ok && before.status !== 404) {
        return json({ ok: false, error: `agent ${spec.key}: ${before.error}` }, 502);
      }
      if (!before.ok) id = null;
      else {
        // Versioned agents: target Main via ?branch_id — a bare PATCH can land
        // on a draft while Main keeps serving the old config.
        const tip = before.body as AgentShape & VersionedAgentShape;
        const branch = await resolveMainBranchId(key, id, tip);
        const path = `/v1/convai/agents/${encodeURIComponent(id)}` +
          (branch.ok ? `?branch_id=${encodeURIComponent(branch.branchId)}` : "");
        // Ours merge into the agent's platform_settings so a PATCH that
        // replaced the object whole would still keep everything else there.
        const livePlatform = ((before.body as { platform_settings?: Record<string, unknown> } | null)
          ?.platform_settings) ?? {};
        const patchBody: Record<string, unknown> = {
          name: spec.name,
          conversation_config: conversationConfig,
          platform_settings: { ...livePlatform, guardrails: GUARDRAILS, overrides: CLIENT_OVERRIDES },
        };
        if (branch.ok) patchBody.version_description = `Mesita fleet sync ${spec.key} ${hash.slice(0, 12)}`;
        const patch = await elFetch(key, path, { method: "PATCH", body: patchBody });
        if (!patch.ok) return json({ ok: false, error: `agent ${spec.key}: ${patch.error}` }, 502);
        const after = await elFetch(key, path);
        const liveAgent = after.ok ? (after.body as AgentShape).conversation_config?.agent : undefined;
        const liveHash = await agentHash(
          typeof liveAgent?.prompt?.prompt === "string" ? liveAgent.prompt.prompt : "",
          typeof liveAgent?.first_message === "string" ? liveAgent.first_message : "",
        );
        const liveTools = [...(liveAgent?.prompt?.tool_ids ?? [])].sort();
        const platformAfter = after.ok
          ? (after.body as { platform_settings?: { guardrails?: unknown } }).platform_settings
          : null;
        const guardrailIssues = guardrailsDrift(platformAfter?.guardrails ?? null);
        const callLength = allowsCallLength(platformAfter);
        agentsOut[spec.key] = { id, name: spec.name, hash };
        agentReport.push({
          key: spec.key,
          id,
          action: "updated",
          branch_id: branch.ok ? branch.branchId : null,
          hash,
          live_hash: liveHash,
          tool_ids: toolIds,
          guardrail_drift: guardrailIssues,
          call_length_override: callLength,
          ok: liveHash === hash && JSON.stringify(liveTools) === JSON.stringify([...toolIds].sort()) &&
            guardrailIssues.length === 0 && callLength,
        });
        continue;
      }
    }

    const created = await elFetch(key, "/v1/convai/agents/create", {
      method: "POST",
      body: { name: spec.name, conversation_config: conversationConfig, platform_settings: { guardrails: GUARDRAILS, overrides: CLIENT_OVERRIDES } },
    });
    if (!created.ok) return json({ ok: false, error: `agent ${spec.key}: ${created.error}` }, 502);
    const newId = (created.body as { agent_id?: string } | null)?.agent_id ?? null;
    if (!newId) return json({ ok: false, error: `agent ${spec.key} created but no agent_id` }, 502);
    // Read the created agent back before reporting ok.
    const readBack = await elFetch(key, `/v1/convai/agents/${encodeURIComponent(newId)}`);
    agentsOut[spec.key] = { id: newId, name: spec.name, hash };
    agentReport.push({
      key: spec.key,
      id: newId,
      action: "created",
      hash,
      tool_ids: toolIds,
      ok: readBack.ok,
      ...(readBack.ok ? {} : { read_back_error: readBack.error }),
    });
  }

  // 3 · The call engine reads agents.a1's id from here.
  const { error: saveErr } = await saveAgentsConfig({
    ...agentsConfig,
    agents: agentsOut,
    fleetSyncedAt: new Date().toISOString(),
  });
  const result = { mode, tools: toolReport, agents: agentReport, config_saved: !saveErr };
  if (saveErr) return json({ ok: false, error: `config_save: ${saveErr.message}`, ...result }, 500);
  const failed = failedVerification(agentReport);
  if (failed) return json({ ok: false, error: failed, ...result }, 502);
  return json({ ok: true, ...result });
}
