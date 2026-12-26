// Supabase Edge Function — internal-reservationist-sync (internal)
//
// Config-as-code for the ElevenLabs Reservationist FLEET: makes the LIVE
// workspace match Mesita's spec via the ElevenLabs management API — the
// ELEVENLABS_KEY never leaves EF env, so an operator (or an agent session with
// SQL access) can wire everything without touching the console.
//
// Body: { mode?: "inspect" (default) | "fleet" | "prune" | "workflows"
//          | "knowledge" | "calls" | "transcript" | "phones" | "tests"
//          | "run_tests" | "test_results" | "version" | "webhook" }
// Another mode: 400. No ELEVENLABS_KEY (sk_…): 503.
//
//   inspect    read-only: each agent read back and compared with the repo
//              (prompt hash, tools, knowledge doc, end_call, workflow).
//   fleet      upsert the tools, then push every agent's prompt, first
//              message, tools and settings; store ids + hash in agents_config.
//   prune      delete agents that left the fleet (a key agents_config names
//              that FLEET no longer has) and drop their key; nothing else
//              is touched (fleet tools are managed by fleet mode
//              and never deleted here).
//   workflows  Commit AgentWorkflowRequestModel for a1 and a3 (the whole fleet) from fleetWorkflows()
//              onto each agent's Main branch (?branch_id + version_description).
//              Workflows only — Procedures stay unused (Alpha).
//   calls      read-only: the newest conversations ({ limit?: 1..30, default 10 }).
//   transcript read-only: one conversation ({ conversation_id }) turn by turn
//              with every tool call.
//   phones     Import Mesita's reservations number (and the old guest line, if
//              any) into ElevenLabs and bind every line to the one inbound
//              agent, a3, which serves places only (MESITA-3974, MESITA-7159).
//              Idempotent: imports what is missing, re-binds what is pointed at
//              the wrong agent, leaves correct rows untouched.
//   tests      Create or update the simulated-call tests of
//              _shared/reservations/reservationist/tests.ts, matched by name.
//   run_tests  Run each agent's tests ({ agent } for one); answers one
//              invocation id per agent.
//   test_results  { invocation_ids } read back: passed / failed / pending and
//              the evaluator's reason.
//   version    The spec hash of the deployed code (agents-deploy.yml waits
//              until it equals main's before syncing).
//   webhook    Make the workspace post-call webhook post to this project's
//              webhook-elevenlabs-post-call with the events `transcript` and
//              `call_initiation_failure`; a 502 names any drift left
//              (MESITA-5565). { recreate: true } makes a new webhook and secret.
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
// knowledge) is a 502 with "N of M agents failed verification" (M: the
// agents read back, the two-agent fleet); a run whose
// agents_config save failed (fleet, knowledge) is a 500 "config_save: …".
// Both bodies still carry the full report.
//
// Layout: this file authenticates and checks the mode;
// _shared/reservations/reservationist/sync/run.ts loads only the context the
// mode needs and dispatches; sync/modes/<mode>.ts holds each mode;
// sync/el-client.ts the ElevenLabs fetch wrapper and shapes (MESITA-5448).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { resolveElevenLabsKey } from "../_shared/integrations/elevenlabs/elevenlabs.ts";
import {
  type BaseCtx,
  type Mode,
  MODE_NAMES,
  type ModeBody,
} from "../_shared/reservations/reservationist/sync/modes/context.ts";
import { runSyncMode } from "../_shared/reservations/reservationist/sync/run.ts";

serveJson("internal-reservationist-sync", async (req) => {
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

  const base: BaseCtx = { key, mode, body, env };
  return runSyncMode(base);
});
