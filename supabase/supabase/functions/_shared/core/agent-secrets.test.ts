import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { AGENT_SECRET, AGENT_TOOL_DOOR_VERSION, moveAgentSecretsToVault, readAgentSecret, saveAgentSecret } from "./agent-secrets.ts";
import { checkAgentSecret } from "./request.ts";

// MESITA-5623 (auth): an agent tool call is let in by the tool secret in
// Vault, and by nothing app_config holds. These pin who gets in, that a
// refusal never reads more than it must, and that no answer carries a secret.

const TOOL = "tsec_0123456789abcdef";

/** Vault behind the three functions. `from` throws: nothing here may read a table. */
function fakeVault(start: { tool?: string; error?: string } = {}) {
  const seen = { reads: 0, calls: [] as Array<{ fn: string; args: Record<string, unknown> }> };
  const admin = {
    from: (table: string) => {
      throw new Error(`a secret must not be read from ${table}`);
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      seen.calls.push({ fn, args });
      if (start.error) return Promise.resolve({ data: null, error: { message: start.error } });
      if (fn === "service_agent_secret") {
        seen.reads++;
        const hit = args.p_name === AGENT_SECRET.tool && start.tool;
        return Promise.resolve({ data: hit ? { secret: start.tool, ref: "" } : null, error: null });
      }
      if (fn === "service_agent_secrets_to_vault") {
        return Promise.resolve({ data: { copied: [], removed: ["toolSecret", 7, "postCallWebhook"] }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, seen };
}

const open = (admin: SupabaseClient) => ({ admin, env: { url: "https://proj.supabase.co", anonKey: "a", serviceKey: "s" } });

Deno.test("agent tool: the secret in Vault lets the call in; a wrong one is 401", async () => {
  const right = fakeVault({ tool: TOOL });
  const ctx = open(right.admin);
  assertEquals(await checkAgentSecret(ctx, ` ${TOOL} `), ctx, "the right secret answers the context");
  assertEquals(right.seen.calls, [{ fn: "service_agent_secret", args: { p_name: "agents_tool_secret" } }]);

  for (const sent of ["tsec_wrong", TOOL.slice(0, -1), `${TOOL}x`]) {
    const res = await checkAgentSecret(open(fakeVault({ tool: TOOL }).admin), sent);
    assertEquals(res instanceof Response && res.status, 401, sent);
  }
});

Deno.test("agent tool: no header is 401 with no Vault read; no secret in Vault lets nobody in", async () => {
  for (const header of [null, "", "   "]) {
    const { admin, seen } = fakeVault({ tool: TOOL });
    const res = await checkAgentSecret(open(admin), header);
    assertEquals([res instanceof Response && res.status, seen.reads], [401, 0], JSON.stringify(header));
  }
  // The refusal says which door answered: the agents deploy waits for it on
  // every agent-* function before the secrets leave app_config.
  const refused = await checkAgentSecret(open(fakeVault({ tool: TOOL }).admin), null);
  assertEquals(refused instanceof Response && (await refused.json()).door, AGENT_TOOL_DOOR_VERSION);
  // Vault holds no tool secret: an empty or a guessed header must not match "nothing".
  for (const sent of ["anything", "null", "undefined"]) {
    const res = await checkAgentSecret(open(fakeVault({}).admin), sent);
    assertEquals(res instanceof Response && res.status, 401, sent);
  }
});

Deno.test("agent tool: a Vault read that fails is 503, and neither answer carries the secret", async () => {
  const failed = await checkAgentSecret(open(fakeVault({ error: `permission denied near ${TOOL}` }).admin), TOOL);
  const refused = await checkAgentSecret(open(fakeVault({ tool: TOOL }).admin), "tsec_wrong");
  for (const [res, status] of [[failed, 503], [refused, 401]] as const) {
    const text = await (res as Response).text();
    assertEquals((res as Response).status, status);
    assertEquals(text.includes(TOOL), false, "the read error is logged, not answered");
  }
});

Deno.test("Vault door: a read trims, tells none from failed; a save and the move send what the SQL expects", async () => {
  const none = await readAgentSecret(fakeVault({}).admin, AGENT_SECRET.postCall);
  assertEquals(none, { ok: true, secret: "", ref: "" });
  assertEquals(await readAgentSecret(fakeVault({ error: "down" }).admin, AGENT_SECRET.tool), { ok: false, error: "down" });

  const { admin, seen } = fakeVault({});
  assertEquals(await saveAgentSecret(admin, AGENT_SECRET.postCall, "wsec_x", "wh_1"), { error: null });
  assertEquals(seen.calls[0], {
    fn: "service_agent_secret_set",
    args: { p_name: "elevenlabs_post_call_webhook_secret", p_secret: "wsec_x", p_ref: "wh_1" },
  });
  assertEquals(await moveAgentSecretsToVault(admin), { ok: true, removed: ["toolSecret", "postCallWebhook"] });
  assertEquals(seen.calls[1], { fn: "service_agent_secrets_to_vault", args: { p_remove: true } });
  assertEquals(await saveAgentSecret(fakeVault({ error: "down" }).admin, AGENT_SECRET.tool, "x"), { error: { message: "down" } });
});
