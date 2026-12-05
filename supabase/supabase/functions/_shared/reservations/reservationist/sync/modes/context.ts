// internal-reservationist-sync · what each mode is handed.
//
// Two stages, the second a superset of the first, loaded by run.ts only as
// far as the mode needs (a read-only `calls` never touches app_config):
//   BaseCtx       the ElevenLabs key and the request body.
//   WorkspaceCtx  + agents_config, the tool secret from Vault (checked), the
//                 door to the post-call secret, and the live workspace tools
//                 and agents.

import type { EFEnv } from "../../../../core/auth.ts";
import type { ToolRow } from "../el-client.ts";

export const MODE_NAMES = [
  "inspect",
  "fleet",
  "prune",
  "workflows",
  "knowledge",
  "calls",
  "transcript",
  "phones",
  "tests",
  "run_tests",
  "test_results",
  "version",
  "webhook",
] as const;
export type Mode = typeof MODE_NAMES[number];

export type ModeBody = {
  mode?: unknown;
  conversation_id?: unknown;
  limit?: unknown;
  /** run_tests: run one agent's tests only ("a1" … "a4"). */
  agent?: unknown;
  /** run_tests: only these calls, by label ("never accepts another hour")
   *  or full name. Each costs ElevenLabs credits (MESITA-4134). */
  tests?: unknown;
  /** test_results: the invocation ids run_tests answered. */
  invocation_ids?: unknown;
  /** webhook: create a new post-call webhook (and secret) even if one already posts here. */
  recreate?: unknown;
};

export type BaseCtx = {
  key: string;
  mode: Mode;
  body: ModeBody;
  env: EFEnv;
};

export type ConfiguredAgents = Record<string, { id?: string; name?: string; hash?: string } | undefined>;

/** The agents' secrets in Vault, as mode "webhook" uses them (MESITA-5623). */
export type SecretsDoor = {
  /** The saved post-call signing secret and the webhook it was minted for; both "" when none. */
  readPostCall: () => Promise<{ ok: true; id: string; secret: string } | { ok: false; error: string }>;
  savePostCall: (id: string, secret: string) => Promise<{ error: { message: string } | null }>;
  /** Takes both secrets out of app_config.agents_config; Vault keeps them. Answers the keys removed. */
  leaveAppConfig: () => Promise<{ ok: true; removed: string[] } | { ok: false; error: string }>;
};

export type WorkspaceCtx = BaseCtx & {
  agentsConfig: Record<string, unknown>;
  /** From Vault (agents_tool_secret), never from agents_config. */
  toolSecret: string;
  secrets: SecretsDoor;
  configuredAgents: ConfiguredAgents;
  toolRows: ToolRow[];
  toolIdByName: Map<string, string>;
  listedAgents: Array<{ agent_id?: string; name?: string }>;
  /** Writes app_config.agents_config (the whole object). */
  saveAgentsConfig: (next: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
};

/** "2 of 4 agents failed verification", or null when every row read back ok.
 *  A partial failure is a 502: the operator must not read it as done. */
export function failedVerification(rows: Array<Record<string, unknown>>): string | null {
  const failed = rows.filter((r) => r.ok !== true).length;
  return failed > 0 ? `${failed} of ${rows.length} agents failed verification` : null;
}
