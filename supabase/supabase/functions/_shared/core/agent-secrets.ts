// The agents' two secrets, kept in Vault (MESITA-5623), never in app_config:
//
//   tool      what an ElevenLabs agent tool presents as `x-agent-secret`
//   postCall  what signs a post-call event; its `ref` is the id of the
//             workspace webhook ElevenLabs minted it for
//
// The service role reads and writes them through three SQL functions
// (migration 20261218130000). Nothing here logs a value or puts one in an
// error: a caller answers with the name of what failed, never with what it read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const AGENT_SECRET = {
  tool: "agents_tool_secret",
  postCall: "elevenlabs_post_call_webhook_secret",
} as const;
export type AgentSecretName = typeof AGENT_SECRET[keyof typeof AGENT_SECRET];

/**
 * What the deployed agent tool door reads. Every refusal of a tool call
 * answers it (401, `door`), so supabase/scripts/sync-agents.sh can wait until
 * each agent-* function live is one that reads Vault before the plain-text
 * copies leave app_config: a function still on older code would refuse every
 * call once they are gone. Add one whenever the door changes where the
 * secret is read from, or a tool the fleet pushes needs code the live
 * functions do not have yet.
 *   1 (no `door` answered)  app_config.agents_config.toolSecret
 *   2                       Vault, agents_tool_secret
 *   3                       Vault; agent-caller-identify takes expect "call"
 *                           (inbound_call_take, MESITA-6305): an older one
 *                           reads it as no expect and 404s an unknown
 *                           number, which a3 would hear as over the cap
 */
export const AGENT_TOOL_DOOR_VERSION = 3;

/** `secret` is "" when Vault holds none under that name. */
export type AgentSecretRead =
  | { ok: true; secret: string; ref: string }
  | { ok: false; error: string };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** One secret from Vault. A failed read is its own answer, not "no secret". */
export async function readAgentSecret(admin: SupabaseClient, name: AgentSecretName): Promise<AgentSecretRead> {
  const { data, error } = await admin.rpc("service_agent_secret", { p_name: name });
  if (error) return { ok: false, error: error.message };
  const row = data as { secret?: unknown; ref?: unknown } | null;
  return { ok: true, secret: text(row?.secret), ref: text(row?.ref) };
}

/** Creates or replaces one secret in Vault. `ref` says what it belongs to. */
export async function saveAgentSecret(
  admin: SupabaseClient,
  name: AgentSecretName,
  secret: string,
  ref = "",
): Promise<{ error: { message: string } | null }> {
  const { error } = await admin.rpc("service_agent_secret_set", { p_name: name, p_secret: secret, p_ref: ref });
  return { error: error ? { message: error.message } : null };
}

/**
 * Takes what app_config.agents_config still holds of the two secrets out of
 * it, copying to Vault first whatever Vault lacks. Idempotent; answers the
 * keys it removed, never a value.
 */
export async function moveAgentSecretsToVault(
  admin: SupabaseClient,
): Promise<{ ok: true; removed: string[] } | { ok: false; error: string }> {
  const { data, error } = await admin.rpc("service_agent_secrets_to_vault", { p_remove: true });
  if (error) return { ok: false, error: error.message };
  const removed = (data as { removed?: unknown } | null)?.removed;
  return { ok: true, removed: Array.isArray(removed) ? removed.filter((k): k is string => typeof k === "string") : [] };
}
