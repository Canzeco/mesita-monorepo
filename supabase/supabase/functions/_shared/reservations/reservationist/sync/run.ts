// internal-reservationist-sync · the mode dispatch (MESITA-5448):
// loads only the context stage the mode needs, then runs it.

import { json } from "../../../core/http.ts";
import { adminClient } from "../../../core/auth.ts";
import { writeAgentsConfig } from "../../../admin/write-config.ts";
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

// The tool secret + agent state — read live so a SQL rotation propagates on
// the next sync — then the workspace's tools and agents.
async function loadWorkspace(base: BaseCtx): Promise<WorkspaceCtx | Response> {
  const admin = adminClient(base.env);
  const { data: settings } = await admin
    .from("app_config")
    .select("agents_config")
    .eq("id", 1)
    .maybeSingle();
  const agentsConfig = (settings?.agents_config ?? {}) as Record<string, unknown>;
  const toolSecret = ((agentsConfig.toolSecret as string | undefined) ?? "").trim();
  if (!toolSecret) {
    return json({ ok: false, error: "app_config.agents_config.toolSecret missing" }, 500);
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
  };
}

/** Runs one validated mode, loading the workspace first when it needs it. */
export async function runSyncMode(base: BaseCtx): Promise<Response> {
  const entry = MODES[base.mode];
  if (entry.stage === "base") return entry.run(base);
  const ws = await loadWorkspace(base);
  if (ws instanceof Response) return ws;
  return entry.run(ws);
}
