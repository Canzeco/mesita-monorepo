import { assertEquals } from "jsr:@std/assert@1";
import { POST_CALL_WEBHOOK, postCallDrift, type PostCallState, postCallWebhookUrl } from "./post-call-webhook.ts";
import { webhook } from "./sync/modes/webhook.ts";
import type { WorkspaceCtx } from "./sync/modes/context.ts";

// MESITA-5565: the post-call webhook is how a reservation call ends. These pin
// the two ways it was lost without a sound: a registration nobody checked, and
// a secret that exists only in the answer that created the webhook.

const URL_WANT = postCallWebhookUrl("https://proj.supabase.co");

function state(over: Partial<PostCallState> = {}): PostCallState {
  return {
    settings: {},
    selectedId: "wh_1",
    events: [...POST_CALL_WEBHOOK.events],
    webhooks: [{ webhook_id: "wh_1", webhook_url: URL_WANT, auth_type: "hmac", is_disabled: false }],
    ...over,
  };
}

Deno.test("the spec names a function that exists", () => {
  const fn = new URL(`../../../${POST_CALL_WEBHOOK.function}/index.ts`, import.meta.url);
  assertEquals(Deno.statSync(fn).isFile, true, "a renamed function must rename POST_CALL_WEBHOOK.function too");
});

Deno.test("drift: in sync, a renamed function, a missing event, an extra one, a disabled webhook", () => {
  assertEquals(postCallDrift(state(), URL_WANT), []);
  const old = "https://proj.supabase.co/functions/v1/eleven-webhook-post-call";
  assertEquals(
    postCallDrift(state({ webhooks: [{ webhook_id: "wh_1", webhook_url: old, auth_type: "hmac" }] }), URL_WANT),
    [`it posts to ${old}, not ${URL_WANT}`],
  );
  assertEquals(postCallDrift(state({ events: ["transcript"] }), URL_WANT), ["event call_initiation_failure is off"]);
  assertEquals(
    postCallDrift(state({ events: ["transcript", "call_initiation_failure", "audio"] }), URL_WANT),
    ["event audio is on"],
  );
  assertEquals(postCallDrift(state({ selectedId: null }), URL_WANT), ["no post-call webhook is set in the workspace"]);
  assertEquals(
    postCallDrift(
      state({ webhooks: [{ webhook_id: "wh_1", webhook_url: URL_WANT, auth_type: "hmac", is_auto_disabled: true }] }),
      URL_WANT,
    ),
    ["ElevenLabs disabled it after repeated failures"],
  );
});

// A tiny ElevenLabs: the settings and the webhooks, changed by the calls the mode makes.
// `refuses` names calls ElevenLabs answers 500 to; `keepsDisabled` answers the
// enable and leaves the webhook off, as it does for one it disabled itself.
function fakeWorkspace(
  start: { selectedId: string | null; events: string[]; hooks: Array<Record<string, unknown>> },
  opts: { refuses?: string[]; keepsDisabled?: boolean } = {},
) {
  const ws = { ...start, calls: [] as string[] };
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    ws.calls.push(`${method} ${path}`);
    const answer = (v: unknown) => Promise.resolve(new Response(JSON.stringify(v), { status: 200 }));
    if (opts.refuses?.includes(`${method} ${path}`)) {
      return Promise.resolve(new Response(JSON.stringify({ detail: "refused" }), { status: 500 }));
    }
    if (path.startsWith("/v1/workspace/webhooks/") && method === "PATCH") {
      const hook = ws.hooks.find((h) => path.endsWith(`/${h.webhook_id}`));
      if (hook && !opts.keepsDisabled) Object.assign(hook, { is_disabled: false, is_auto_disabled: false });
      return answer({});
    }
    if (path === "/v1/convai/settings" && method === "GET") {
      return answer({ webhooks: { post_call_webhook_id: ws.selectedId, events: ws.events, transcript_format: "json" } });
    }
    if (path === "/v1/convai/settings" && method === "PATCH") {
      ws.selectedId = body.webhooks.post_call_webhook_id;
      ws.events = body.webhooks.events;
      return answer({});
    }
    if (path === "/v1/workspace/webhooks" && method === "GET") return answer({ webhooks: ws.hooks });
    if (path === "/v1/workspace/webhooks" && method === "POST") {
      ws.hooks.push({ webhook_id: "wh_new", webhook_url: body.settings.webhook_url, auth_type: "hmac" });
      return answer({ webhook_id: "wh_new", webhook_secret: "wsec_minted" });
    }
    if (method === "DELETE") {
      ws.hooks = ws.hooks.filter((h) => !path.endsWith(`/${h.webhook_id}`));
      return answer({});
    }
    return answer({});
  }) as typeof fetch;
  return { ws, restore: () => (globalThis.fetch = real) };
}

function ctx(
  agentsConfig: Record<string, unknown>,
  saved: unknown[],
  saveFails = false,
  body: WorkspaceCtx["body"] = {},
): WorkspaceCtx {
  return {
    key: "sk_test",
    mode: "webhook",
    body,
    env: { url: "https://proj.supabase.co", anonKey: "a", serviceKey: "s" },
    agentsConfig,
    toolSecret: "t",
    configuredAgents: {},
    toolRows: [],
    toolIdByName: new Map(),
    listedAgents: [],
    saveAgentsConfig: (next) => {
      saved.push(next);
      return Promise.resolve({ error: saveFails ? { message: "db down" } : null });
    },
  };
}

Deno.test("webhook mode: a renamed function gets a new webhook, its secret saved, both events on", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_old",
    events: ["transcript"],
    hooks: [{
      webhook_id: "wh_old",
      webhook_url: "https://proj.supabase.co/functions/v1/eleven-webhook-post-call",
      auth_type: "hmac",
    }],
  });
  try {
    const saved: unknown[] = [];
    const res = await webhook(ctx({ toolSecret: "t", agents: { a1: { id: "x" } } }, saved));
    const text = await res.text();
    const out = JSON.parse(text);
    assertEquals([res.status, out.ok, out.drift, out.webhook_id], [200, true, [], "wh_new"]);
    assertEquals([ws.selectedId, ws.events], ["wh_new", ["transcript", "call_initiation_failure"]]);
    const kept = saved[0] as { toolSecret: string; agents: unknown; postCallWebhook: { id: string; secret: string } };
    assertEquals([kept.toolSecret, kept.postCallWebhook.id, kept.postCallWebhook.secret], ["t", "wh_new", "wsec_minted"]);
    assertEquals(text.includes("wsec_minted"), false, "the secret never leaves in the answer");
    assertEquals(
      ws.calls.indexOf("POST /v1/workspace/webhooks") < ws.calls.indexOf("PATCH /v1/convai/settings"),
      true,
    );
  } finally {
    restore();
  }
});

Deno.test("webhook mode: a second run changes nothing", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_new",
    events: ["call_initiation_failure", "transcript"],
    hooks: [{ webhook_id: "wh_new", webhook_url: URL_WANT, auth_type: "hmac" }],
  });
  try {
    const saved: unknown[] = [];
    const res = await webhook(ctx({ postCallWebhook: { id: "wh_new", url: URL_WANT, secret: "wsec_minted" } }, saved));
    const out = await res.json();
    assertEquals([out.ok, out.actions, saved.length], [true, ["already correct"], 0]);
    assertEquals(ws.calls.some((c) => !c.startsWith("GET ")), false);
  } finally {
    restore();
  }
});

Deno.test("webhook mode: a secret that could not be saved selects nothing and removes the new webhook", async () => {
  const { ws, restore } = fakeWorkspace({ selectedId: null, events: [], hooks: [] });
  try {
    const res = await webhook(ctx({}, [], true));
    assertEquals([res.status, ws.selectedId, ws.hooks.length], [500, null, 0]);
  } finally {
    restore();
  }
});

// MESITA-5620: ElevenLabs shows a webhook's secret once. A webhook this sync
// did not create is one whose secret Mesita cannot know, whatever the env says.

const HAND = { webhook_id: "wh_hand", webhook_url: URL_WANT, auth_type: "hmac" };
const OURS = { postCallWebhook: { id: "wh_ours", url: URL_WANT, secret: "wsec_ours" } };

Deno.test("webhook mode: a webhook made by hand is never adopted, even with the env secret set; a new one replaces it", async () => {
  Deno.env.set("ELEVENLABS_WEBHOOK_SECRET", "a-secret-nobody-can-match-to-wh_hand");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_hand",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ ...HAND }],
  });
  try {
    const saved: unknown[] = [];
    // The saved webhook is another one, long gone: its secret is not wh_hand's either.
    const res = await webhook(ctx({ postCallWebhook: { id: "wh_gone", url: URL_WANT, secret: "wsec_gone" } }, saved));
    const out = await res.json();
    assertEquals([res.status, out.ok, out.webhook_id, out.secret], [200, true, "wh_new", { env: true, stored: true }]);
    assertEquals(ws.selectedId, "wh_new");
    assertEquals((saved[0] as typeof OURS).postCallWebhook.secret, "wsec_minted");
    assertEquals(out.actions[0], "webhook wh_hand posts here but its secret is not saved: replaced, not adopted");
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_hand", "wh_new"], "the old webhook stays, unselected");
  } finally {
    Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
    restore();
  }
});

Deno.test("webhook mode: a hand-made webhook that cannot be replaced does not end green, env secret or not", async () => {
  Deno.env.set("ELEVENLABS_WEBHOOK_SECRET", "a-secret-nobody-can-match-to-wh_hand");
  const { ws, restore } = fakeWorkspace(
    { selectedId: "wh_hand", events: ["transcript", "call_initiation_failure"], hooks: [{ ...HAND }] },
    { refuses: ["POST /v1/workspace/webhooks"] },
  );
  try {
    const saved: unknown[] = [];
    const res = await webhook(ctx({}, saved));
    const out = await res.json();
    assertEquals([res.status, out.ok, saved.length, ws.selectedId], [502, false, 0, "wh_hand"]);
    assertEquals(String(out.error).startsWith("create webhook: "), true);
  } finally {
    Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
    restore();
  }
});

Deno.test("webhook mode: recreate replaces even the webhook whose secret is saved", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }],
  });
  try {
    const saved: unknown[] = [];
    const res = await webhook(ctx({ ...OURS, toolSecret: "t" }, saved, false, { recreate: true }));
    const out = await res.json();
    assertEquals([res.status, out.ok, out.webhook_id, ws.selectedId], [200, true, "wh_new", "wh_new"]);
    const kept = saved[0] as { toolSecret: string; postCallWebhook: { id: string; secret: string } };
    assertEquals([kept.toolSecret, kept.postCallWebhook.id, kept.postCallWebhook.secret], ["t", "wh_new", "wsec_minted"]);
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_new"]);
  } finally {
    restore();
  }
});

Deno.test("webhook mode: its own webhook, switched off, is switched back on and kept", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac", is_disabled: true }],
  });
  try {
    const saved: unknown[] = [];
    const res = await webhook(ctx({ ...OURS }, saved));
    const out = await res.json();
    assertEquals([res.status, out.ok, out.drift, out.actions], [200, true, [], ["enabled webhook wh_ours"]]);
    assertEquals([ws.hooks[0].is_disabled, saved.length], [false, 0]);
    assertEquals(ws.calls.includes("PATCH /v1/workspace/webhooks/wh_ours"), true);
  } finally {
    restore();
  }
});

Deno.test("webhook mode: a webhook ElevenLabs keeps disabled fails the run and names recreate", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const start = () => ({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac", is_auto_disabled: true }],
  });
  // The enable is answered, and the webhook is still off on the read back.
  const stuck = fakeWorkspace(start(), { keepsDisabled: true });
  try {
    const res = await webhook(ctx({ ...OURS }, []));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes('stayed disabled: run mode "webhook" with { "recreate": true }'), true);
  } finally {
    stuck.restore();
  }
  // The enable itself is refused.
  const refused = fakeWorkspace(start(), { refuses: ["PATCH /v1/workspace/webhooks/wh_ours"] });
  try {
    const res = await webhook(ctx({ ...OURS }, []));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes('"recreate": true'), true);
  } finally {
    refused.restore();
  }
});
