import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { checkPostCallSignature, postCallGate, postCallMethodNotAllowed, refusePostCall } from "./call-webhook.ts";
import { POST_CALL_DOOR_VERSION } from "./reservationist/post-call-webhook.ts";

// MESITA-5565, MESITA-5620: the door of webhook-elevenlabs-post-call is public.
// These pin who gets in, what a stranger's knock costs, and what each refusal
// answers (ElevenLabs tries again on a 503, not on a 400).

async function sign(secret: string, t: number, raw: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${raw}`));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${t},v0=${hex}`;
}

const T = 1_800_000_000;
const RAW = '{"type":"call_initiation_failure"}';

/** app_config as the gate reads it: counts the reads, answers `row` or `error`. */
function fakeAdmin(answer: { secret?: string; error?: string }) {
  const seen = { reads: 0 };
  const admin = {
    from: (table: string) => {
      if (table !== "app_config") throw new Error(`unexpected table ${table}`);
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: () => {
          seen.reads++;
          return Promise.resolve(
            answer.error
              ? { data: null, error: { message: answer.error } }
              : { data: { agents_config: { postCallWebhook: { id: "wh_1", secret: answer.secret } } }, error: null },
          );
        },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { admin, seen };
}

function withEnvSecret<R>(value: string | null, run: () => Promise<R>): Promise<R> {
  const was = Deno.env.get("ELEVENLABS_WEBHOOK_SECRET");
  if (value === null) Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  else Deno.env.set("ELEVENLABS_WEBHOOK_SECRET", value);
  return run().finally(() => {
    if (was === undefined) Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
    else Deno.env.set("ELEVENLABS_WEBHOOK_SECRET", was);
  });
}

Deno.test("gate: either secret opens the door; no secret, a wrong one and an old event do not", async () => {
  const header = await sign("saved-by-sync", T, RAW);
  assertEquals((await checkPostCallSignature(RAW, header, ["old-env-secret", "saved-by-sync"], T)).ok, true);
  assertEquals(await checkPostCallSignature(RAW, header, ["", " "], T), { ok: false, code: "not_configured" });
  assertEquals(await checkPostCallSignature(RAW, header, ["old-env-secret"], T), { ok: false, code: "bad_signature" });
  assertEquals(
    await checkPostCallSignature(RAW, header, ["old-env-secret", "saved-by-sync"], T + 3 * 60 * 60),
    { ok: false, code: "stale_event" },
  );
  assertEquals(await checkPostCallSignature(RAW + " ", header, ["saved-by-sync"], T), { ok: false, code: "bad_signature" });
});

Deno.test("gate: no signature header, or one that does not parse, is 400 with no app_config read", async () => {
  await withEnvSecret(null, async () => {
    for (const header of [null, "", "garbage", "t=abc,v0=00", `t=${T}`, `t=${T},v0=not-hex`]) {
      const { admin, seen } = fakeAdmin({ secret: "saved-by-sync" });
      const gate = await postCallGate(admin, RAW, header, T);
      assertEquals(gate, { ok: false, code: "bad_signature" }, `header ${JSON.stringify(header)}`);
      assertEquals(seen.reads, 0, `header ${JSON.stringify(header)} must not read app_config`);
      assertEquals(refusePostCall(gate as { ok: false; code: "bad_signature" }).status, 400);
    }
  });
});

Deno.test("gate: the env secret opens with no read; the saved one opens with one", async () => {
  await withEnvSecret("env-secret", async () => {
    const byEnv = fakeAdmin({ secret: "saved-by-sync" });
    assertEquals(await postCallGate(byEnv.admin, RAW, await sign("env-secret", T, RAW), T), { ok: true });
    assertEquals(byEnv.seen.reads, 0);

    const bySaved = fakeAdmin({ secret: "saved-by-sync" });
    assertEquals(await postCallGate(bySaved.admin, RAW, await sign("saved-by-sync", T, RAW), T), { ok: true });
    assertEquals(bySaved.seen.reads, 1);

    const stranger = fakeAdmin({ secret: "saved-by-sync" });
    assertEquals(
      await postCallGate(stranger.admin, RAW, await sign("someone-else", T, RAW), T),
      { ok: false, code: "bad_signature" },
    );
  });
});

Deno.test("gate: a failed app_config read is config_read_failed, never not_configured or bad_signature", async () => {
  const header = await sign("saved-by-sync", T, RAW);
  await withEnvSecret(null, async () => {
    const { admin } = fakeAdmin({ error: "connection reset" });
    assertEquals(
      await postCallGate(admin, RAW, header, T),
      { ok: false, code: "config_read_failed", error: "connection reset" },
    );
  });
  // With an env secret that did not open it, the saved one might have: still not a 400.
  await withEnvSecret("old-env-secret", async () => {
    const { admin } = fakeAdmin({ error: "connection reset" });
    assertEquals((await postCallGate(admin, RAW, header, T) as { code: string }).code, "config_read_failed");
  });
  // No secret anywhere, and the read worked: that is not_configured.
  await withEnvSecret(null, async () => {
    const { admin } = fakeAdmin({});
    assertEquals(await postCallGate(admin, RAW, header, T), { ok: false, code: "not_configured" });
  });
});

Deno.test("door: 503 for what is Mesita's to fix, 400 for the request's, and neither answer carries a secret", async () => {
  const cases = [
    [{ ok: false, code: "not_configured" }, 503],
    [{ ok: false, code: "config_read_failed", error: "password authentication failed for wsec_x" }, 503],
    [{ ok: false, code: "bad_signature" }, 400],
    [{ ok: false, code: "stale_event" }, 400],
  ] as const;
  for (const [gate, status] of cases) {
    const res = refusePostCall(gate);
    const text = await res.text();
    assertEquals(res.status, status, gate.code);
    assertEquals(JSON.parse(text).code, gate.code);
    assertEquals(text.includes("wsec_x"), false, "the read error is logged, not answered");
  }
});

Deno.test("door: a GET answers 405 with the door version sync-agents.sh waits for", async () => {
  const res = postCallMethodNotAllowed();
  assertEquals([res.status, (await res.json()).door], [405, POST_CALL_DOOR_VERSION]);
});
