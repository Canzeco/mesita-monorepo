// Supabase Edge Function — supabase-edgefunc-sync-reservationist (internal)
//
// Config-as-code for the ElevenLabs Reservationist FLEET: makes the LIVE
// workspace match Mesita's spec via the ElevenLabs management API — the
// ELEVENLABS_KEY never leaves EF env, so an operator (or an agent session with
// SQL access) can wire everything without touching the console.
//
// Body: { mode?: "inspect" | "fleet" | "prune" | "workflows" | "knowledge"
//          | "phones" }
//
//   inspect    read-only: each agent read back and compared with the repo
//              (prompt hash, tools, knowledge doc, end_call, workflow).
//   fleet      upsert the tools, then push every agent's prompt, first
//              message, tools and settings; store ids + hash in agents_config.
//   prune      delete agents that left the fleet (a key agents_config names
//              that FLEET no longer has) and drop their key; nothing else
//              is touched (fleet tools are managed by fleet mode
//              and never deleted here).
//   workflows  Commit AgentWorkflowRequestModel for a1–a4 from fleetWorkflows()
//              onto each agent's Main branch (?branch_id + version_description).
//              Workflows only — Procedures stay unused (Alpha).
//   phones     Import the two Twilio reservation lines into ElevenLabs and bind
//              each to its INBOUND agent: the place-facing line → a4, the
//              guest-facing line → a3. An imported number binds to exactly ONE
//              agent, which is why the two audiences cannot share a line — on a
//              single line one side always hears "no Mesita account with this
//              number". Idempotent: imports what is missing, re-binds what is
//              pointed at the wrong agent, leaves correct rows untouched.
//   tests      Create or update the simulated-call tests of
//              _shared/reservations/reservationist/tests.ts, matched by name.
//   run_tests  Run each agent's tests ({ agent } for one); answers one
//              invocation id per agent.
//   test_results  { invocation_ids } read back: passed / failed / pending and
//              the evaluator's reason.
//   version    The spec hash of the deployed code (agents-deploy.yml waits
//              until it equals main's before syncing).
//   knowledge  Push knowledgeFor(agent) as ONE KB text doc PER AGENT
//              (a1-kb-v9 …); each agent ends with exactly that doc attached
//              on Main (usage_mode=prompt). Docs are renamed in place.
//
// THE REPO WINS. Everything the agents say and how they sound lives in
// _shared/reservations/reservationist/; every fleet run pushes all of it. A console edit
// lasts until the next run and shows as drift in inspect. Run the three
// writing modes in order: fleet, knowledge, workflows.
//
// Auth: verify_jwt = true + requireInternalRequest — invoke via pg_net with the
// vault scheduler_service_role_key, exactly like the cron schedulers do.
//
// Status: a read-back that fails verification on some agents (workflows,
// knowledge) is a 502 with "N of 4 agents failed verification"; a run whose
// agents_config save failed (fleet, knowledge) is a 500 "config_save: …".
// Both bodies still carry the full report.
//
// Layout: this file authenticates, loads only the context the mode needs and
// dispatches; modes/<mode>.ts holds each mode; el-client.ts the ElevenLabs
// fetch wrapper and shapes.
//
// Deploy: supabase functions deploy supabase-edgefunc-sync-reservationist

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { adminClient } from "../_shared/core/auth.ts";
import { writeAgentsConfig } from "../_shared/admin/write-config.ts";
import { resolveElevenLabsKey } from "../_shared/integrations/elevenlabs/elevenlabs.ts";
import { elFetch, type ToolRow } from "./el-client.ts";
import {
  type BaseCtx,
  type ConfiguredAgents,
  type Mode,
  MODE_NAMES,
  type ModeBody,
  type WorkspaceCtx,
} from "./modes/context.ts";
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

serveJson("supabase-edgefunc-sync-reservationist", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env } = ctx;

  const key = await resolveElevenLabsKey();
  if (!key?.startsWith("sk_")) {
    return json({ ok: false, error: "ELEVENLABS_KEY not configured" }, 503);
  }

  const body = await readJsonOr<ModeBody>(req, {});
  const rawMode = typeof body.mode === "string" ? body.mode : "inspect";
  if (!(MODE_NAMES as readonly string[]).includes(rawMode)) {
    return json({
      ok: false,
      error: `unknown mode ${JSON.stringify(rawMode)}; use ${MODE_NAMES.join("|")}`,
    }, 400);
  }
  const mode = rawMode as Mode;
  const entry = MODES[mode];

  const base: BaseCtx = { key, mode, body, env };
  if (entry.stage === "base") return entry.run(base);
  const ws = await loadWorkspace(base);
  if (ws instanceof Response) return ws;
  return entry.run(ws);
});
