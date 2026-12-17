// internal-reservationist-sync · the mode dispatch (MESITA-5448):
// loads only the context stage the mode needs, then runs it.

import { json } from "../../../core/http.ts";
import { adminClient } from "../../../core/auth.ts";
import { writeAgentsConfig } from "../../../admin/write-config.ts";
import { AGENT_SECRET, moveAgentSecretsToVault, readAgentSecret, saveAgentSecret } from "../../../core/agent-secrets.ts";
import { elFetch, type ToolRow } from "./el-client.ts";
import { type BaseCtx, type ConfiguredAgents, type Mode, type WorkspaceCtx } from "./modes/context.ts";
import { calls } from "./modes/calls.ts";
import { transcript } from "./modes/transcript.ts";
import { phones } from "./modes/phones.ts";
import { prune } from "./modes/prune.ts";
import { workflows } from "./modes/workflows.ts";
import { knowledge } from "./modes/knowledge.ts";
import { inspect } from "./modes/inspect.ts";
import { fleet } from "./modes/fleet.ts";
import { runTests, testResults, tests } from "./modes/tests.ts";
import { version } from "./modes/version.ts";
import { webhook } from "./modes/webhook.ts";
import { specHash } from "../index.ts";

// Each mode names the context stage it needs; the handler loads exactly that.
type ModeEntry =
  | { stage: "base"; run: (ctx: BaseCtx) => Promise<Response> }
  | { stage: "workspace"; run: (ctx: WorkspaceCtx) => Promise<Response> };

const MODES: Record<Mode, ModeEntry> = {
  inspect: { stage: "workspace", run: inspect },
  fleet: { stage: "workspace", run: fleet },
  prune: { stage: "workspace", run: prune },
  workflows: { stage: "workspace", run: workflows },
  knowledge: { stage: "workspace", run: knowledge },
  // Read-only call observability. WHY: prompts and graphs were being tuned
  // blind — the transcript lives only in ElevenLabs and the key never leaves
  // EF env. `calls` lists recent conversations, `transcript` replays one.
  calls: { stage: "base", run: calls },
  transcript: { stage: "base", run: transcript },
  phones: { stage: "workspace", run: phones },
  // Simulated-call tests (MESITA-3967): the repo's tests pushed, run, read.
  tests: { stage: "workspace", run: tests },
  run_tests: { stage: "workspace", run: runTests },
  test_results: { stage: "base", run: testResults },
  // The deployed code's spec hash; GitHub waits on it (MESITA-3968).
  version: { stage: "base", run: version },
  // The workspace post-call webhook: URL, events, secret (MESITA-5565).
  webhook: { stage: "workspace", run: webhook },
};

// The tool secret (Vault, MESITA-5623) + agent state — read live so a SQL
// rotation propagates on the next sync — then the workspace's tools and agents.
async function loadWorkspace(base: BaseCtx): Promise<WorkspaceCtx | Response> {
  const admin = adminClient(base.env);
  const { data: settings } = await admin
    .from("app_config")
    .select("agents_config")
    .eq("id", 1)
    .maybeSingle();
  const agentsConfig = (settings?.agents_config ?? {}) as Record<string, unknown>;
  const tool = await readAgentSecret(admin, AGENT_SECRET.tool);
  if (!tool.ok) return json({ ok: false, error: `the agents' tool secret could not be read: ${tool.error}` }, 500);
  const toolSecret = tool.secret;
  if (!toolSecret) {
    return json({ ok: false, error: `the agents' tool secret is not in Vault (${AGENT_SECRET.tool})` }, 500);
  }
  const configuredAgents = (agentsConfig.agents ?? {}) as ConfiguredAgents;

  const toolsRes = await elFetch(base.key, "/v1/convai/tools");
  if (!toolsRes.ok) return json({ ok: false, error: toolsRes.error }, 502);
  const toolRows: ToolRow[] = (toolsRes.body as { tools?: ToolRow[] } | null)?.tools ?? [];
  const toolIdByName = new Map<string, string>();
  for (const t of toolRows) {
    if (t.id && t.tool_config?.name) toolIdByName.set(t.tool_config.name, t.id);
  }
  const listResEarly = await elFetch(base.key, "/v1/convai/agents?page_size=100");
  if (!listResEarly.ok) return json({ ok: false, error: listResEarly.error }, 502);
  const listedAgents = (listResEarly.body as {
    agents?: Array<{ agent_id?: string; name?: string }>;
  } | null)?.agents ?? [];

  return {
    ...base,
    agentsConfig,
    toolSecret,
    configuredAgents,
    toolRows,
    toolIdByName,
    listedAgents,
    saveAgentsConfig: async (next) => {
      const { error } = await writeAgentsConfig(admin, next);
      return { error };
    },
    secrets: {
      readPostCall: async () => {
        const saved = await readAgentSecret(admin, AGENT_SECRET.postCall);
        return saved.ok ? { ok: true, id: saved.ref, secret: saved.secret } : saved;
      },
      savePostCall: (id, secret) => saveAgentSecret(admin, AGENT_SECRET.postCall, secret, id),
      leaveAppConfig: () => moveAgentSecretsToVault(admin),
    },
  };
}

/** A JSON object answer with the spec hash of the code that ran it
 *  (MESITA-7166). Right after a deploy Supabase can still serve one call
 *  from the old copy, so the deploy script checks every step's hash, not
 *  only the version's, and runs again a step the old code answered. */
export async function stampSpec(res: Response, hash: () => Promise<string> = specHash): Promise<Response> {
  if (!(res.headers.get("Content-Type") ?? "").includes("application/json")) return res;
  const body = await res.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) || "spec_hash" in body) return res;
  return json({ ...body, spec_hash: await hash() }, res.status);
}

/** Runs one validated mode, loading the workspace first when it needs it. */
export async function runSyncMode(base: BaseCtx): Promise<Response> {
  const entry = MODES[base.mode];
  if (entry.stage === "base") return stampSpec(await entry.run(base));
  const ws = await loadWorkspace(base);
  if (ws instanceof Response) return stampSpec(ws);
  return stampSpec(await entry.run(ws));
}
