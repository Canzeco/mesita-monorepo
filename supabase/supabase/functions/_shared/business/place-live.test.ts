// tellPlace (MESITA-5806): the writer's nudge reaches the row's own place,
// carries kind and id only, and never fails the write that caused it.
//
// A real supabase-js client runs against a stub fetch, as in
// _shared/core/realtime.test.ts.

import { assertEquals } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { tellPlace } from "./place-live.ts";

const PLACE = "00000000-0000-4000-8000-00000000c806";
const OTHER = "00000000-0000-4000-8000-00000000d806";
const ROW = "00000000-0000-4000-8000-00000000e806";

type Seen = { url: string; body: unknown };

function stubbed(opts: { flags: unknown; row?: { place_id: string } | null }) {
  const seen: Seen[] = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const text = await req.text();
    seen.push({ url: req.url, body: text ? JSON.parse(text) : null });
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (req.url.includes("/rest/v1/app_config")) return ok({ feature_flags: opts.flags });
    if (req.url.includes("/rest/v1/wallet_purchases") || req.url.includes("/rest/v1/pay_bills")) {
      return opts.row ? ok(opts.row) : new Response(null, { status: 406 });
    }
    if (req.url.includes("/realtime/v1/api/broadcast")) return new Response(null, { status: 202 });
    return new Response("unexpected", { status: 500 });
  };
  const admin = createClient("https://stub.supabase.co", "service-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
    realtime: { fetch: fetchStub as typeof fetch },
    // deno-lint-ignore no-explicit-any
  } as any) as SupabaseClient;
  const topics = () =>
    seen.filter((s) => s.url.includes("/realtime/")).map((s) => (s.body as { messages: { topic: string; payload: unknown }[] }).messages[0]);
  return { admin, seen, topics };
}

Deno.test("a voucher whose place is not given is read from its row and told to that place", async () => {
  const { admin, topics } = stubbed({ flags: { realtime: true }, row: { place_id: PLACE } });
  assertEquals(await tellPlace(admin, "voucher", ROW), true);
  assertEquals(topics(), [{ topic: `place:${PLACE}`, payload: { kind: "voucher", id: ROW } }].map((m) => ({ ...m, event: "change", private: true })));
});

Deno.test("a bill whose place is given goes there with no row read", async () => {
  const { admin, seen, topics } = stubbed({ flags: { realtime: true }, row: { place_id: OTHER } });
  assertEquals(await tellPlace(admin, "bill", ROW, PLACE), true);
  assertEquals(seen.some((s) => s.url.includes("/rest/v1/pay_bills")), false);
  assertEquals(topics().map((m) => m.topic), [`place:${PLACE}`]);
});

Deno.test("flag off, a row that is gone, or a broken client: false, nothing sent, never a throw", async () => {
  const off = stubbed({ flags: {}, row: { place_id: PLACE } });
  assertEquals(await tellPlace(off.admin, "voucher", ROW), false);
  assertEquals(off.topics().length, 0);

  const gone = stubbed({ flags: { realtime: true }, row: null });
  assertEquals(await tellPlace(gone.admin, "bill", ROW), false);
  assertEquals(gone.topics().length, 0);

  const broken = {
    from: () => {
      throw new Error("no database");
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  assertEquals(await tellPlace(broken, "payment", ROW), false);
  assertEquals(await tellPlace(broken, "payment", ROW, PLACE), false);
});
