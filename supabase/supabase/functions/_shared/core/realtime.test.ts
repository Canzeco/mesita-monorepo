// publishToUser's promises (MESITA-5700): with the flag off nothing leaves;
// with it on, one private broadcast goes to the guest's own topic with the
// service key, carrying kind and id and nothing else; and a failure is an
// answer, never a throw, so it cannot fail the write that caused it.
//
// A real supabase-js client runs here against a stub fetch, so the test sees
// the request Realtime would get, not a guess at the library's calls.

import { assertEquals } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { placeTopic, publishToPlace, publishToUser, type UserEvent, userEventPayload, userTopic } from "./realtime.ts";

const GUEST = "00000000-0000-4000-8000-00000000a570";
const ROW = "00000000-0000-4000-8000-00000000b570";
const PLACE = "00000000-0000-4000-8000-00000000c580";
const KEY = "service-key-for-the-test";

type Seen = { url: string; headers: Headers; body: unknown };

/** A real admin client whose every request lands in `seen`. */
function stubbed(opts: { flags: unknown; broadcast?: () => Response | Promise<Response> }) {
  const seen: Seen[] = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const text = await req.text();
    seen.push({ url: req.url, headers: req.headers, body: text ? JSON.parse(text) : null });
    if (req.url.includes("/rest/v1/app_config")) {
      return new Response(JSON.stringify({ feature_flags: opts.flags }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (req.url.includes("/realtime/v1/api/broadcast")) {
      return opts.broadcast ? await opts.broadcast() : new Response(null, { status: 202 });
    }
    return new Response("unexpected", { status: 500 });
  };
  const admin = createClient("https://stub.supabase.co", KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
    realtime: { fetch: fetchStub as typeof fetch },
    // deno-lint-ignore no-explicit-any
  } as any) as SupabaseClient;
  const broadcasts = () => seen.filter((s) => s.url.includes("/realtime/"));
  return { admin, seen, broadcasts };
}

Deno.test("with the flag off, missing or not the boolean true, nothing is published", async () => {
  for (const flags of [{}, { realtime: false }, { realtime: "true" }, null]) {
    const { admin, broadcasts } = stubbed({ flags });
    assertEquals(await publishToUser(admin, GUEST, { kind: "notification", id: ROW }), false);
    assertEquals(broadcasts().length, 0, JSON.stringify(flags));
    assertEquals(admin.getChannels().length, 0);
  }
});

Deno.test("with the flag on, one private broadcast goes to the guest's own topic", async () => {
  const { admin, broadcasts } = stubbed({ flags: { realtime: true } });
  assertEquals(await publishToUser(admin, GUEST.toUpperCase(), { kind: "notification", id: ROW }), true);
  const sent = broadcasts();
  assertEquals(sent.length, 1);
  assertEquals(new URL(sent[0].url).pathname, "/realtime/v1/api/broadcast");
  assertEquals(sent[0].body, {
    messages: [{
      topic: `user:${GUEST}`,
      event: "change",
      payload: { kind: "notification", id: ROW },
      private: true,
    }],
  });
  assertEquals(sent[0].headers.get("apikey"), KEY);
  assertEquals(sent[0].headers.get("authorization"), `Bearer ${KEY}`);
  assertEquals(admin.getChannels().length, 0, "the client keeps no channel after a publish");
});

Deno.test("the event carries kind and id and nothing else", async () => {
  const { admin, broadcasts } = stubbed({ flags: { realtime: true } });
  const loud = { kind: "credit", id: ROW, amount: 1500, name: "Ana", phone: "+528112345678" } as UserEvent;
  assertEquals(await publishToUser(admin, GUEST, loud), true);
  assertEquals(await publishToUser(admin, GUEST, { kind: "reservation" }), true);
  const payloads = broadcasts().map((s) => (s.body as { messages: { payload: unknown }[] }).messages[0].payload);
  assertEquals(payloads, [{ kind: "credit", id: ROW }, { kind: "reservation" }]);
});

Deno.test("an event that is not { kind, id? } is refused, never sent", async () => {
  const bad: unknown[] = [
    null,
    "notification",
    [],
    {},
    { kind: "" },
    { kind: "Ana Lopez" },
    { kind: "credit", id: "1500" },
    { kind: "credit", id: "+528112345678" },
    { kind: "credit", id: 1500 },
    { kind: 7 },
  ];
  for (const event of bad) assertEquals(userEventPayload(event), null, JSON.stringify(event));
  const { admin, seen } = stubbed({ flags: { realtime: true } });
  assertEquals(await publishToUser(admin, GUEST, { kind: "credit", id: "1500" }), false);
  assertEquals(await publishToUser(admin, "not-a-uuid", { kind: "credit" }), false);
  assertEquals(seen.length, 0, "a refused event does not even read the flag");
  assertEquals(userTopic(GUEST), `user:${GUEST}`);
});

Deno.test("a failed publish answers false and never throws", async () => {
  const refused = stubbed({
    flags: { realtime: true },
    broadcast: () => new Response(JSON.stringify({ error: "too many messages" }), { status: 429 }),
  });
  assertEquals(await publishToUser(refused.admin, GUEST, { kind: "notification" }), false);
  assertEquals(refused.broadcasts().length, 1);
  assertEquals(refused.admin.getChannels().length, 0);

  const down = stubbed({
    flags: { realtime: true },
    broadcast: () => Promise.reject(new TypeError("network down")),
  });
  assertEquals(await publishToUser(down.admin, GUEST, { kind: "notification" }), false);

  // A flag read that throws outright is also only an answer.
  const broken = {
    from: () => {
      throw new Error("no database");
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  assertEquals(await publishToUser(broken, GUEST, { kind: "notification" }), false);
});

// ━━━ The place's topic (MESITA-5806) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Deno.test("place: with the flag off nothing is published", async () => {
  for (const flags of [{}, { realtime: false }, null]) {
    const { admin, broadcasts } = stubbed({ flags });
    assertEquals(await publishToPlace(admin, PLACE, { kind: "voucher", id: ROW }), false);
    assertEquals(broadcasts().length, 0, JSON.stringify(flags));
  }
});

Deno.test("place: with the flag on, one private broadcast goes to place:<id>, kind and id only", async () => {
  const { admin, broadcasts } = stubbed({ flags: { realtime: true } });
  const loud = { kind: "voucher", id: ROW, amount_cents: 1500, guest: "Ana" } as UserEvent;
  assertEquals(await publishToPlace(admin, PLACE.toUpperCase(), loud), true);
  const sent = broadcasts();
  assertEquals(sent.length, 1);
  assertEquals(sent[0].body, {
    messages: [{ topic: `place:${PLACE}`, event: "change", payload: { kind: "voucher", id: ROW }, private: true }],
  });
  assertEquals(sent[0].headers.get("authorization"), `Bearer ${KEY}`);
  assertEquals(admin.getChannels().length, 0);
  assertEquals(placeTopic(PLACE), `place:${PLACE}`);
});

Deno.test("place: a bad id or event is refused before the flag read; a failure is false, never a throw", async () => {
  const { admin, seen } = stubbed({ flags: { realtime: true } });
  assertEquals(await publishToPlace(admin, "place-1", { kind: "bill" }), false);
  assertEquals(await publishToPlace(admin, PLACE, { kind: "Bill paid" }), false);
  assertEquals(seen.length, 0);
  const down = stubbed({ flags: { realtime: true }, broadcast: () => Promise.reject(new TypeError("network down")) });
  assertEquals(await publishToPlace(down.admin, PLACE, { kind: "bill", id: ROW }), false);
});
