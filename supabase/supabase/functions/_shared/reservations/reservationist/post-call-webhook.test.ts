import { assertEquals } from "jsr:@std/assert@1";
import {
  POST_CALL_WEBHOOK,
  postCallDrift,
  type PostCallState,
  logUrl,
  postCallWebhookUrl,
  projectFunctionAt,
  retiredWebhooks,
} from "./post-call-webhook.ts";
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
// enable and leaves the webhook off, as it does for one it disabled itself;
// `blindAfterSelect` answers 503 to every read once the settings PATCH was
// tried; `deleteAnswers` is the status of a DELETE that removes nothing.
function fakeWorkspace(
  start: { selectedId: string | null; events: string[]; hooks: Array<Record<string, unknown>> },
  opts: {
    refuses?: string[];
    keepsDisabled?: boolean;
    appliesRefused?: boolean;
    blindAfterSelect?: boolean;
    deleteAnswers?: number;
  } = {},
) {
  const ws = { ...start, calls: [] as string[] };
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const blind = opts.blindAfterSelect && method === "GET" && ws.calls.includes("PATCH /v1/convai/settings");
    ws.calls.push(`${method} ${path}`);
    const answer = (v: unknown) => Promise.resolve(new Response(JSON.stringify(v), { status: 200 }));
    if (blind) return Promise.resolve(new Response(JSON.stringify({ detail: "unavailable" }), { status: 503 }));
    if (opts.refuses?.includes(`${method} ${path}`)) {
      // `appliesRefused`: ElevenLabs answers 500 to the settings PATCH and applied it all the same.
      if (opts.appliesRefused && path === "/v1/convai/settings" && method === "PATCH") {
        ws.selectedId = body.webhooks.post_call_webhook_id;
        ws.events = body.webhooks.events;
      }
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
    if (method === "DELETE" && opts.deleteAnswers) {
      return Promise.resolve(new Response(JSON.stringify({ detail: "no" }), { status: opts.deleteAnswers }));
    }
    if (method === "DELETE") {
      ws.hooks = ws.hooks.filter((h) => !path.endsWith(`/${h.webhook_id}`));
      return answer({});
    }
    return answer({});
  }) as typeof fetch;
  return { ws, restore: () => (globalThis.fetch = real) };
}

/** Vault and app_config as mode webhook sees them (MESITA-5623). `vault` is
 *  the saved post-call secret; `plain` is what app_config.agents_config still
 *  holds. A save writes `vault`; leaving app_config empties `plain`. */
type Store = {
  vault: { id: string; secret: string } | null;
  plain: Record<string, unknown>;
  saves: number;
  left: number;
};

function store(vault: Store["vault"] = null, plain: Record<string, unknown> = {}): Store {
  return { vault, plain, saves: 0, left: 0 };
}

function ctx(
  st: Store,
  opts: { saveFails?: boolean; readFails?: boolean; leaveFails?: boolean; savesBeforeFailing?: number } = {},
  body: WorkspaceCtx["body"] = {},
): WorkspaceCtx {
  return {
    key: "sk_test",
    mode: "webhook",
    body,
    env: { url: "https://proj.supabase.co", anonKey: "a", serviceKey: "s" },
    agentsConfig: st.plain,
    toolSecret: "tsec_tool",
    configuredAgents: {},
    toolRows: [],
    toolIdByName: new Map(),
    listedAgents: [],
    saveAgentsConfig: () => {
      throw new Error("mode webhook must not write app_config.agents_config");
    },
    secrets: {
      readPostCall: () =>
        Promise.resolve(
          opts.readFails
            ? { ok: false as const, error: "vault down" }
            : { ok: true as const, id: st.vault?.id ?? "", secret: st.vault?.secret ?? "" },
        ),
      savePostCall: (id, secret) => {
        if (opts.saveFails || (opts.savesBeforeFailing !== undefined && st.saves >= opts.savesBeforeFailing)) {
          return Promise.resolve({ error: { message: "db down" } });
        }
        st.saves++;
        st.vault = { id, secret };
        return Promise.resolve({ error: null });
      },
      leaveAppConfig: () => {
        if (opts.leaveFails) return Promise.resolve({ ok: false as const, error: "db down" });
        st.left++;
        const removed = ["toolSecret", "postCallWebhook"].filter((k) => k in st.plain);
        for (const k of removed) delete st.plain[k];
        return Promise.resolve({ ok: true as const, removed });
      },
    },
  };
}

Deno.test("webhook mode: a renamed function gets a new webhook, its secret saved in Vault, both events on", async () => {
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
    const st = store(null, { agents: { a1: { id: "x" } } });
    const res = await webhook(ctx(st));
    const text = await res.text();
    const out = JSON.parse(text);
    assertEquals([res.status, out.ok, out.drift, out.webhook_id], [200, true, [], "wh_new"]);
    assertEquals([ws.selectedId, ws.events], ["wh_new", ["transcript", "call_initiation_failure"]]);
    assertEquals(st.vault, { id: "wh_new", secret: "wsec_minted" });
    assertEquals(st.plain, { agents: { a1: { id: "x" } } }, "app_config keeps its agents and gains no secret");
    assertEquals(text.includes("wsec_minted"), false, "the secret never leaves in the answer");
    assertEquals(
      ws.calls.indexOf("POST /v1/workspace/webhooks") < ws.calls.indexOf("PATCH /v1/convai/settings"),
      true,
    );
    // Once the new one is selected, the webhook at the retired URL is deleted (MESITA-5624).
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_new"]);
    assertEquals(
      ws.calls.indexOf("PATCH /v1/convai/settings") < ws.calls.indexOf("DELETE /v1/workspace/webhooks/wh_old"),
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
    const st = store({ id: "wh_new", secret: "wsec_minted" });
    const res = await webhook(ctx(st));
    const out = await res.json();
    assertEquals([out.ok, out.actions, st.saves], [true, ["already correct"], 0]);
    assertEquals(ws.calls.some((c) => !c.startsWith("GET ")), false);
  } finally {
    restore();
  }
});

Deno.test("webhook mode: a secret that could not be saved selects nothing and removes the new webhook", async () => {
  const { ws, restore } = fakeWorkspace({ selectedId: null, events: [], hooks: [] });
  try {
    const st = store(null, { toolSecret: "tsec_tool" });
    const res = await webhook(ctx(st, { saveFails: true }));
    assertEquals([res.status, ws.selectedId, ws.hooks.length], [500, null, 0]);
    assertEquals([st.left, st.plain.toolSecret], [0, "tsec_tool"], "a failed run takes nothing out of app_config");
  } finally {
    restore();
  }
});

// MESITA-5623: both secrets live in Vault. The run that ends right is the one
// that takes the plain-text copies out of app_config, and no answer carries one.

Deno.test("webhook mode: a run that ends right takes both secrets out of app_config and says only their keys", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { restore } = fakeWorkspace({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }],
  });
  try {
    const st = store({ id: "wh_ours", secret: "wsec_ours" }, {
      agents: { a1: { id: "x" } },
      toolSecret: "tsec_tool",
      postCallWebhook: { id: "wh_ours", url: URL_WANT, secret: "wsec_ours" },
    });
    const res = await webhook(ctx(st));
    const text = await res.text();
    const out = JSON.parse(text);
    assertEquals([res.status, out.ok, st.left], [200, true, 1]);
    assertEquals(st.plain, { agents: { a1: { id: "x" } } });
    assertEquals(out.actions, ["removed toolSecret, postCallWebhook from app_config.agents_config (Vault holds the secrets)"]);
    assertEquals([text.includes("wsec_ours"), text.includes("tsec_tool")], [false, false], "no secret in the answer");
  } finally {
    restore();
  }
});

Deno.test("webhook mode: secrets that could not leave app_config, or a secret that could not be read, fail the run", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const start = () => ({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }],
  });
  const stuck = fakeWorkspace(start());
  try {
    const res = await webhook(ctx(store({ id: "wh_ours", secret: "wsec_ours" }), { leaveFails: true }));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes("could not be removed from app_config: db down"), true);
  } finally {
    stuck.restore();
  }
  const blind = fakeWorkspace(start());
  try {
    const res = await webhook(ctx(store({ id: "wh_ours", secret: "wsec_ours" }), { readFails: true }));
    const out = await res.json();
    assertEquals([res.status, out.error], [500, "secret_read: vault down"]);
    // Nothing was created on a guess that no secret is saved.
    assertEquals(blind.ws.calls.some((c) => !c.startsWith("GET ")), false);
  } finally {
    blind.restore();
  }
});

// MESITA-5620: ElevenLabs shows a webhook's secret once. A webhook this sync
// did not create is one whose secret Mesita cannot know, whatever the env says.

const HAND = { webhook_id: "wh_hand", webhook_url: URL_WANT, auth_type: "hmac" };
const OURS = { id: "wh_ours", secret: "wsec_ours" };

Deno.test("webhook mode: a webhook made by hand is never adopted, even with the env secret set; a new one replaces it", async () => {
  Deno.env.set("ELEVENLABS_WEBHOOK_SECRET", "a-secret-nobody-can-match-to-wh_hand");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_hand",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ ...HAND }],
  });
  try {
    // The saved webhook is another one, long gone: its secret is not wh_hand's either.
    const st = store({ id: "wh_gone", secret: "wsec_gone" });
    const res = await webhook(ctx(st));
    const out = await res.json();
    assertEquals([res.status, out.ok, out.webhook_id, out.secret], [200, true, "wh_new", { env: true, stored: true }]);
    assertEquals(ws.selectedId, "wh_new");
    assertEquals(st.vault, { id: "wh_new", secret: "wsec_minted" });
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
    const st = store();
    const res = await webhook(ctx(st));
    const out = await res.json();
    assertEquals([res.status, out.ok, st.saves, ws.selectedId], [502, false, 0, "wh_hand"]);
    assertEquals(String(out.error).startsWith("create webhook: "), true);
  } finally {
    Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
    restore();
  }
});

Deno.test("webhook mode: recreate replaces even the webhook whose secret is saved, and saves the new secret in Vault", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }],
  });
  try {
    const st = store({ ...OURS });
    const res = await webhook(ctx(st, {}, { recreate: true }));
    const text = await res.text();
    const out = JSON.parse(text);
    assertEquals([res.status, out.ok, out.webhook_id, ws.selectedId], [200, true, "wh_new", "wh_new"]);
    assertEquals([st.vault, st.saves], [{ id: "wh_new", secret: "wsec_minted" }, 1]);
    assertEquals([text.includes("wsec_minted"), text.includes("wsec_ours")], [false, false]);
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
    const st = store({ ...OURS });
    const res = await webhook(ctx(st));
    const out = await res.json();
    assertEquals([res.status, out.ok, out.drift, out.actions], [200, true, [], ["enabled webhook wh_ours"]]);
    assertEquals([ws.hooks[0].is_disabled, st.saves], [false, 0]);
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
    const res = await webhook(ctx(store({ ...OURS })));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes('stayed disabled: run mode "webhook" with { "recreate": true }'), true);
  } finally {
    stuck.restore();
  }
  // The enable itself is refused.
  const refused = fakeWorkspace(start(), { refuses: ["PATCH /v1/workspace/webhooks/wh_ours"] });
  try {
    const res = await webhook(ctx(store({ ...OURS })));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes('"recreate": true'), true);
  } finally {
    refused.restore();
  }
});

// MESITA-5639: a new webhook that could not be selected never leaves the door
// checking with a secret ElevenLabs does not sign with: every call result
// would be refused as bad_signature and wait for the cron.

const OURS_LIVE = () => ({
  selectedId: "wh_ours",
  events: ["transcript", "call_initiation_failure"],
  hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }],
});
const SELECT = "PATCH /v1/convai/settings";

Deno.test("webhook mode: recreate with a failing settings PATCH answers 502 and keeps the secret of the webhook still selected", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace(OURS_LIVE(), { refuses: [SELECT] });
  try {
    const st = store({ ...OURS });
    const res = await webhook(ctx(st, {}, { recreate: true }));
    const text = await res.text();
    const out = JSON.parse(text);
    assertEquals([res.status, out.ok, ws.selectedId], [502, false, "wh_ours"]);
    assertEquals(st.vault, { ...OURS }, "the door still checks with the secret ElevenLabs signs with");
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_ours"], "the new webhook, whose secret nobody holds, is gone");
    assertEquals(String(out.error).startsWith("set post-call webhook: "), true);
    assertEquals(String(out.error).endsWith("the saved secret is still wh_ours's, the webhook ElevenLabs signs with"), true);
    assertEquals([text.includes("wsec_minted"), text.includes("wsec_ours"), st.left], [false, false, 0]);
  } finally {
    restore();
  }
});

Deno.test("webhook mode: a settings PATCH ElevenLabs refused and applied all the same keeps the new secret", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace(OURS_LIVE(), { refuses: [SELECT], appliesRefused: true });
  try {
    const st = store({ ...OURS });
    const res = await webhook(ctx(st, {}, { recreate: true }));
    assertEquals([res.status, ws.selectedId], [502, "wh_new"]);
    assertEquals(st.vault, { id: "wh_new", secret: "wsec_minted" });
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_new"]);
  } finally {
    restore();
  }
});

Deno.test("webhook mode: with no saved secret for the selected webhook, a failed PATCH keeps the new one and the next run selects it", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const st = store({ id: "wh_gone", secret: "wsec_gone" });
  const failing = fakeWorkspace(
    { selectedId: "wh_hand", events: ["transcript", "call_initiation_failure"], hooks: [{ ...HAND }] },
    { refuses: [SELECT] },
  );
  try {
    const res = await webhook(ctx(st));
    assertEquals([res.status, failing.ws.selectedId], [502, "wh_hand"]);
    assertEquals(st.vault, { id: "wh_new", secret: "wsec_minted" });
  } finally {
    failing.restore();
  }
  const { selectedId, events, hooks } = failing.ws;
  const next = fakeWorkspace({ selectedId, events, hooks });
  try {
    const res = await webhook(ctx(st));
    const out = await res.json();
    assertEquals([res.status, out.ok, next.ws.selectedId, st.saves], [200, true, "wh_new", 1]);
    assertEquals(next.ws.calls.includes("POST /v1/workspace/webhooks"), false, "no second webhook is created");
  } finally {
    next.restore();
  }
});

Deno.test("webhook mode: an old secret that could not be put back is said, and the new webhook stays for the next run", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace(OURS_LIVE(), { refuses: [SELECT] });
  try {
    const st = store({ ...OURS });
    const res = await webhook(ctx(st, { savesBeforeFailing: 1 }, { recreate: true }));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes("could not be put back (db down)"), true);
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_new"]);
    assertEquals(st.vault, { id: "wh_new", secret: "wsec_minted" });
  } finally {
    restore();
  }
});

// MESITA-5852: a workspace nobody could read is no ground for a guess, and a
// webhook is deleted only when ElevenLabs says so.

for (const applied of [false, true]) {
  const what = applied ? "applied it all the same" : "did not apply it";
  Deno.test(`webhook mode: PATCH failed (ElevenLabs ${what}) and the workspace cannot be read: nothing is put back or deleted, and the next run settles`, async () => {
    Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
    const st = store({ ...OURS });
    const blind = fakeWorkspace(OURS_LIVE(), { refuses: [SELECT], appliesRefused: applied, blindAfterSelect: true });
    try {
      const res = await webhook(ctx(st, {}, { recreate: true }));
      const text = await res.text();
      const out = JSON.parse(text);
      assertEquals([res.status, out.ok], [502, false]);
      assertEquals(String(out.error).includes("which webhook ElevenLabs signs with is unknown"), true);
      assertEquals(String(out.error).includes("nothing was put back and nothing was deleted"), true);
      assertEquals([st.saves, st.vault], [1, { id: "wh_new", secret: "wsec_minted" }], "no secret is written back");
      assertEquals(blind.ws.calls.some((c) => c.startsWith("DELETE ")), false, "no webhook is deleted");
      assertEquals(blind.ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_new"]);
      assertEquals(out.actions, ["created webhook wh_new and saved its secret"]);
      assertEquals([text.includes("wsec_minted"), text.includes("wsec_ours"), st.left], [false, false, 0]);
    } finally {
      blind.restore();
    }
    assertEquals(blind.ws.selectedId, applied ? "wh_new" : "wh_ours");
    // The next run, the workspace readable again: it reads first and ends on what is selected.
    const { selectedId, events, hooks } = blind.ws;
    const next = fakeWorkspace({ selectedId, events, hooks });
    try {
      const res = await webhook(ctx(st));
      const out = await res.json();
      assertEquals([res.status, out.ok, out.secret.stored], [200, true, true]);
      assertEquals([next.ws.selectedId, st.vault?.id, st.saves], ["wh_new", "wh_new", 1]);
      assertEquals(next.ws.calls.some((c) => c.startsWith("POST ") || c.startsWith("DELETE ")), false);
      assertEquals(next.ws.calls.includes(SELECT), !applied, "it selects only what the failed PATCH left unselected");
      assertEquals(next.ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_new"]);
    } finally {
      next.restore();
    }
  });
}

Deno.test("webhook mode: a new webhook ElevenLabs would not delete is said to stay, never logged as deleted", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace(OURS_LIVE(), { refuses: [SELECT], deleteAnswers: 500 });
  try {
    const st = store({ ...OURS });
    const res = await webhook(ctx(st, {}, { recreate: true }));
    const out = await res.json();
    assertEquals([res.status, out.ok, ws.selectedId], [502, false, "wh_ours"]);
    assertEquals(st.vault, { ...OURS });
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_new"]);
    assertEquals(JSON.stringify(out.actions).includes("deleted the new webhook"), false);
    assertEquals(out.actions.at(-1), "put back the secret of wh_ours, still selected; the new webhook wh_new was not deleted");
    assertEquals(
      String(out.error).includes("The new webhook wh_new could not be deleted (DELETE /v1/workspace/webhooks/wh_new → HTTP 500"),
      true,
    );
  } finally {
    restore();
  }
  // A secret that could not be saved, and a delete that failed: the answer names the webhook left behind.
  const unsaved = fakeWorkspace({ selectedId: null, events: [], hooks: [] }, { deleteAnswers: 503 });
  try {
    const res = await webhook(ctx(store(), { saveFails: true }));
    const out = await res.json();
    assertEquals([res.status, unsaved.ws.hooks.length], [500, 1]);
    assertEquals(String(out.error).includes("The new webhook wh_new, whose secret nobody holds, could not be deleted"), true);
  } finally {
    unsaved.restore();
  }
  // A 404 is a webhook already gone: that one is deleted.
  const gone = fakeWorkspace(OURS_LIVE(), { refuses: [SELECT], deleteAnswers: 404 });
  try {
    const res = await webhook(ctx(store({ ...OURS }), {}, { recreate: true }));
    const out = await res.json();
    assertEquals(out.actions.at(-1), "put back the secret of wh_ours, still selected, and deleted the new webhook wh_new");
    assertEquals(String(out.error).endsWith("the saved secret is still wh_ours's, the webhook ElevenLabs signs with"), true);
  } finally {
    gone.restore();
  }
});

// MESITA-5624: the webhook made by hand at the retired eleven-webhook-post-call
// URL posts to nothing. Once the saved webhook is selected, the sync deletes
// it, and never the webhook that carries call results.

const RETIRED = "https://proj.supabase.co/functions/v1/eleven-webhook-post-call";
const OLD = () => ({ webhook_id: "wh_old", webhook_url: RETIRED, auth_type: "hmac" });
const OTHER = () => ({
  webhook_id: "wh_other",
  webhook_url: "https://other.supabase.co/functions/v1/eleven-webhook-post-call",
  auth_type: "hmac",
});

Deno.test("retiredWebhooks: this project's retired door URLs only, never the selected webhook", () => {
  const hooks = [{ webhook_id: "wh_1", webhook_url: URL_WANT, auth_type: "hmac" }, OLD(), OTHER(), { ...HAND }];
  assertEquals(retiredWebhooks(state({ webhooks: hooks }), "https://proj.supabase.co/").map((w) => w.webhook_id), [
    "wh_old",
  ]);
  // A selected webhook is never retired, wherever it posts: deleting it would lose every call result.
  assertEquals(retiredWebhooks(state({ selectedId: "wh_old", webhooks: hooks }), "https://proj.supabase.co"), []);
});

Deno.test("webhook mode: with the saved webhook selected, a webhook at the retired URL is deleted and read back gone", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }, OLD(), OTHER(), { ...HAND }],
  });
  try {
    const st = store({ ...OURS });
    const res = await webhook(ctx(st));
    const out = await res.json();
    assertEquals([res.status, out.ok, out.webhook_id, out.drift], [200, true, "wh_ours", []]);
    assertEquals(out.actions, [`deleted webhook wh_old at the retired ${RETIRED}`]);
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_other", "wh_hand"]);
    assertEquals(ws.calls.filter((c) => c.startsWith("DELETE ")), ["DELETE /v1/workspace/webhooks/wh_old"]);
    // Read back after the delete: the workspace is read a third time.
    assertEquals(ws.calls.filter((c) => c === "GET /v1/workspace/webhooks").length, 3);
    assertEquals([st.vault, st.saves], [{ ...OURS }, 0]);
  } finally {
    restore();
  }
});

Deno.test("webhook mode: the selected webhook is never deleted, and nothing is while the saved one is not selected", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  // The hand-made webhook at the retired URL still carries call results, and its
  // replacement could not be selected: deleting it would lose every call result.
  const { ws, restore } = fakeWorkspace(
    { selectedId: "wh_old", events: ["transcript", "call_initiation_failure"], hooks: [OLD()] },
    { refuses: [SELECT] },
  );
  try {
    const res = await webhook(ctx(store()));
    const out = await res.json();
    assertEquals([res.status, out.ok, ws.selectedId], [502, false, "wh_old"]);
    assertEquals(ws.calls.includes("DELETE /v1/workspace/webhooks/wh_old"), false);
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_old", "wh_new"]);
  } finally {
    restore();
  }
  // Saved and selected, ElevenLabs refusing the read back: no delete on a guess.
  const blind = fakeWorkspace(
    {
      selectedId: "wh_ours",
      events: ["transcript"],
      hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }, OLD()],
    },
    { blindAfterSelect: true },
  );
  try {
    const res = await webhook(ctx(store({ ...OURS })));
    assertEquals(res.status, 502);
    assertEquals(blind.ws.calls.some((c) => c.startsWith("DELETE ")), false);
  } finally {
    blind.restore();
  }
});

Deno.test("webhook mode: a retired webhook ElevenLabs would not delete, or kept after a 200, fails the run and is named", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const start = () => ({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [{ webhook_id: "wh_ours", webhook_url: URL_WANT, auth_type: "hmac" }, OLD()],
  });
  const refused = fakeWorkspace(start(), { deleteAnswers: 500 });
  try {
    const st = store({ ...OURS }, { toolSecret: "tsec_tool" });
    const res = await webhook(ctx(st));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes(`webhook wh_old at the retired ${RETIRED} could not be deleted (`), true);
    assertEquals(JSON.stringify(out.actions).includes("deleted webhook wh_old"), false);
    assertEquals([st.left, st.plain.toolSecret], [0, "tsec_tool"], "a run that is not right takes nothing out of app_config");
    assertEquals(refused.ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_old"]);
  } finally {
    refused.restore();
  }
  // ElevenLabs answers the DELETE 200 and still lists the webhook: the read back says so.
  const kept = fakeWorkspace(start(), { deleteAnswers: 200 });
  try {
    const res = await webhook(ctx(store({ ...OURS })));
    const out = await res.json();
    assertEquals([res.status, out.ok], [502, false]);
    assertEquals(String(out.error).includes(`webhook wh_old at the retired ${RETIRED} is still in the workspace`), true);
  } finally {
    kept.restore();
  }
});

// MESITA-5932: a retired door is found under any host form of this project,
// and the deploy log names each workspace webhook and what the sync did to it.

const hook = (webhook_id: string, webhook_url: string) => ({ webhook_id, webhook_url, auth_type: "hmac" });

Deno.test("retiredWebhooks: the functions.supabase.co host and a query string are retired; another project's never", () => {
  const hooks = [
    hook("wh_1", URL_WANT),
    hook("wh_fnhost", "https://proj.functions.supabase.co/eleven-webhook-post-call"),
    hook("wh_query", `${RETIRED}?token=abc#x`),
    hook("wh_case", "HTTPS://PROJ.SUPABASE.CO/functions/v1/eleven-webhook-post-call/"),
    OTHER(),
    hook("wh_other_fn", "https://other.functions.supabase.co/eleven-webhook-post-call?x=1"),
    hook("wh_lookalike", "https://proj.supabase.co.evil.example/functions/v1/eleven-webhook-post-call"),
    hook("wh_deeper", "https://proj.supabase.co/functions/v1/eleven-webhook-post-call/extra"),
    hook("wh_bad", "not a url"),
  ];
  assertEquals(
    retiredWebhooks(state({ webhooks: hooks }), "https://proj.supabase.co").map((w) => w.webhook_id),
    ["wh_fnhost", "wh_query", "wh_case"],
  );
  // The live door under the other host form is this project's live door, never retired.
  assertEquals(
    projectFunctionAt("https://proj.functions.supabase.co/webhook-elevenlabs-post-call", "https://proj.supabase.co"),
    "webhook-elevenlabs-post-call",
  );
  // A project on its own domain has one host form: the /functions/v1/ path.
  assertEquals(
    projectFunctionAt("https://api.example.com/functions/v1/eleven-webhook-post-call?a=1", "https://api.example.com/"),
    "eleven-webhook-post-call",
  );
  assertEquals(
    projectFunctionAt("https://example.functions.supabase.co/eleven-webhook-post-call", "https://api.example.com"),
    null,
  );
  // A malformed percent escape on this project's host is never a door and never throws.
  assertEquals(projectFunctionAt("https://proj.supabase.co/functions/v1/%zz", "https://proj.supabase.co"), null);
});

Deno.test("logUrl:scheme, host and path only; a query string or user info never prints", () => {
  assertEquals(logUrl(`${RETIRED}?token=abc`), `${RETIRED} (query hidden)`);
  assertEquals(logUrl("https://user:pw@proj.supabase.co/x"), "https://proj.supabase.co/x (query hidden)");
  assertEquals(logUrl(URL_WANT), URL_WANT);
  assertEquals([logUrl(undefined), logUrl("nope")], ["(no url)", "(not a url)"]);
});

type LogLine = { webhook_id: string; did: string; url: string; created: boolean };

Deno.test("webhook mode: the answer names each workspace webhook and what the run did to it, and carries no secret", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  const FN_HOST = "https://proj.functions.supabase.co/eleven-webhook-post-call?token=tok_hidden";
  const { ws, restore } = fakeWorkspace({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [hook("wh_ours", URL_WANT), hook("wh_fnhost", FN_HOST), OTHER()],
  });
  try {
    const res = await webhook(ctx(store({ ...OURS })));
    const text = await res.text();
    const out = JSON.parse(text);
    assertEquals([res.status, out.ok], [200, true]);
    assertEquals(ws.hooks.map((h) => h.webhook_id), ["wh_ours", "wh_other"]);
    assertEquals(out.webhooks.map((w: LogLine) => [w.webhook_id, w.did, w.url]), [
      ["wh_ours", "selected", URL_WANT],
      ["wh_fnhost", "deleted", "https://proj.functions.supabase.co/eleven-webhook-post-call (query hidden)"],
      ["wh_other", "kept", OTHER().webhook_url],
    ]);
    assertEquals([text.includes("tok_hidden"), text.includes("wsec_ours")], [false, false], "no secret in the answer");
  } finally {
    restore();
  }
});

Deno.test("webhook mode: a failed run still names the webhooks: one created and deleted, one a 200 DELETE left", async () => {
  Deno.env.delete("ELEVENLABS_WEBHOOK_SECRET");
  // Recreate, the select refused: the new webhook is deleted, the old one stays selected.
  const refused = fakeWorkspace(OURS_LIVE(), { refuses: [SELECT] });
  try {
    const res = await webhook(ctx(store({ ...OURS }), {}, { recreate: true }));
    const out = await res.json();
    assertEquals(res.status, 502);
    assertEquals(out.webhooks.map((w: LogLine) => [w.webhook_id, w.did, w.created]), [
      ["wh_ours", "selected", false],
      ["wh_new", "deleted", true],
    ]);
  } finally {
    refused.restore();
  }
  // ElevenLabs answers the DELETE 200 and still lists the webhook: the log says kept, not deleted.
  const kept = fakeWorkspace({
    selectedId: "wh_ours",
    events: ["transcript", "call_initiation_failure"],
    hooks: [hook("wh_ours", URL_WANT), OLD()],
  }, { deleteAnswers: 200 });
  try {
    const res = await webhook(ctx(store({ ...OURS })));
    const out = await res.json();
    assertEquals(res.status, 502);
    assertEquals(out.webhooks.map((w: LogLine) => [w.webhook_id, w.did]), [["wh_ours", "selected"], ["wh_old", "kept"]]);
  } finally {
    kept.restore();
  }
});
