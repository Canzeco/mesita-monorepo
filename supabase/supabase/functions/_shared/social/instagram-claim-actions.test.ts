// MESITA-5750 (Genesis C4, G point 7): no Instagram account is verified in
// Genesis. The DM proof sits behind instagram_verification; off, the guest's
// claim actions refuse it and a DM that arrives proves nothing. Saving a
// handle never reads the switch. On, the DM proof works as it did before.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runInstagramClaimAction } from "./instagram-claim-actions.ts";
import { receiveDms } from "./instagram-dm-proof.ts";
import type { InstagramDmConfig } from "./instagram-dm.ts";

const ANA = "00000000-0000-4000-8000-0000000a5750";
const BEA = "00000000-0000-4000-8000-0000000b5750";
const CFG: InstagramDmConfig = { appSecret: "s", verifyToken: "v", accessToken: "t", username: "mesita" };
const ENV = { url: "https://x.supabase.co", anonKey: "a", serviceKey: "s" };
const CODE = "MESITA-ABC123";

type World = {
  flags: Record<string, unknown>;
  handle: string | null;
  claim: Record<string, unknown> | null;
  upserts: Record<string, unknown>[];
  rpcs: { fn: string; args: Record<string, unknown> }[];
  reads: string[];
};

function world(on: boolean, over: Partial<World> = {}): World {
  return {
    flags: on ? { instagram_verification: true } : {},
    handle: "ana.5750",
    claim: { created_at: new Date().toISOString(), consumer_id: ANA, failed_reason: null },
    upserts: [],
    rpcs: [],
    reads: [],
    ...over,
  };
}

function fakeAdmin(w: World): SupabaseClient {
  const rows: Record<string, () => unknown> = {
    app_config: () => ({ feature_flags: w.flags }),
    consumer_instagram: () => ({ instagram_handle: w.handle, instagram_proved_at: null }),
    consumer_instagram_claims: () => w.claim,
    consumers: () => ({
      avatar_url: null,
      birth_year: 1990,
      consumer_instagram: { use_instagram_photo: false },
    }),
  };
  return {
    from(table: string) {
      w.reads.push(table);
      const q: Record<string, unknown> = {};
      for (const k of ["select", "eq", "is"]) q[k] = () => q;
      q.maybeSingle = () => Promise.resolve({ data: rows[table]?.() ?? null, error: null });
      q.upsert = (row: Record<string, unknown>) => {
        w.upserts.push(row);
        return Promise.resolve({ error: null });
      };
      return q;
    },
    rpc(fn: string, args: Record<string, unknown>) {
      // The stored token read (Vault, MESITA-6200) is not a claim action.
      if (fn === "service_instagram_token") return Promise.resolve({ data: null, error: null });
      w.rpcs.push({ fn, args });
      if (fn === "consumer_instagram_prove") return Promise.resolve({ data: { ok: true, code: "verified" }, error: null });
      return Promise.resolve({ data: false, error: null });
    },
  } as unknown as SupabaseClient;
}

function act(w: World, body: Record<string, unknown>, consumerId = ANA) {
  return runInstagramClaimAction({ admin: fakeAdmin(w), env: ENV, consumerId }, body, () => CFG);
}

function dmBody(text: string): string {
  return JSON.stringify({
    object: "instagram",
    entry: [{ messaging: [{ sender: { id: "igsid-1" }, message: { text } }] }],
  });
}

function fakeFetch(calls: string[]): typeof fetch {
  return (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/me/messages")) return Promise.resolve(new Response("{}"));
    return Promise.resolve(Response.json({ username: "ana.5750" }));
  };
}

Deno.test("flag off: channel answers off even with the Meta secrets set", async () => {
  const res = await act(world(false), { action: "channel" });
  assertEquals(await res.json(), { ok: true, channel: "off", photoCopyLive: false });
});

Deno.test("flag off: start_dm answers dm_unavailable and writes no claim row", async () => {
  const w = world(false);
  const res = await act(w, { action: "start_dm" });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "dm_unavailable");
  assertEquals(w.upserts, []);
  assertEquals(w.reads.includes("consumer_instagram_claims"), false);
});

Deno.test("flag off: dm_status answers dm_unavailable", async () => {
  const res = await act(world(false), { action: "dm_status" });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "dm_unavailable");
});

Deno.test("no Meta secrets: off whatever the flag says", async () => {
  const w = world(true);
  const res = await runInstagramClaimAction({ admin: fakeAdmin(w), env: ENV, consumerId: ANA }, { action: "start_dm" }, () => null);
  assertEquals(res.status, 409);
  assertEquals(w.upserts, []);
});

Deno.test("flag off: two accounts save the same handle, neither reads the flag", async () => {
  const w = world(false);
  for (const id of [ANA, BEA]) {
    const res = await act(w, { action: "set", handle: "@same.5750" }, id);
    assertEquals(res.status, 200);
    assertEquals((await res.json()).handle, "same.5750");
  }
  assertEquals(w.rpcs.map((r) => [r.fn, r.args.p_consumer_id, r.args.p_handle]), [
    ["consumer_instagram_set_handle", ANA, "same.5750"],
    ["consumer_instagram_set_handle", BEA, "same.5750"],
  ]);
  assertEquals(w.reads.includes("app_config"), false);
});

Deno.test("flag off: a DM with a live code proves nothing and asks Meta nothing", async () => {
  const w = world(false);
  const calls: string[] = [];
  await receiveDms(fakeAdmin(w), CFG, ENV.url, dmBody(`here it is ${CODE}`), { fetchImpl: fakeFetch(calls), background: () => {} });
  assertEquals(w.rpcs, []);
  assertEquals(calls, []);
  assertEquals(w.reads, ["app_config"]);
});

Deno.test("flag on: channel answers dm and start_dm issues a code tied to the handle", async () => {
  const w = world(true);
  const channel = await (await act(w, { action: "channel" })).json();
  assertEquals(channel.channel, "dm");
  assertEquals(channel.account, "mesita");
  const res = await act(w, { action: "start_dm" });
  assertEquals(res.status, 200);
  const body = await res.json();
  assert(/^MESITA-[A-Z0-9]{6}$/.test(body.code));
  assertEquals(w.upserts.length, 1);
  assertEquals([w.upserts[0].consumer_id, w.upserts[0].handle, w.upserts[0].code], [ANA, "ana.5750", body.code]);
  const status = await (await act(w, { action: "dm_status" })).json();
  assertEquals(status.status, "pending");
});

Deno.test("flag on: the DM proof works as it did (prove runs, the guest is answered)", async () => {
  const w = world(true);
  const calls: string[] = [];
  await receiveDms(fakeAdmin(w), CFG, ENV.url, dmBody(`here it is ${CODE}`), { fetchImpl: fakeFetch(calls), background: () => {} });
  assertEquals(w.rpcs.map((r) => [r.fn, r.args.p_code, r.args.p_handle]), [["consumer_instagram_prove", CODE, "ana.5750"]]);
  assert(calls.some((u) => u.includes("/me/messages")), "the verified reply is sent");
});
