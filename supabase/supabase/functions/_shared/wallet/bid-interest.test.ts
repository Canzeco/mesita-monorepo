// MESITA-7598: telling the guests of bid_interest. Once per guest is SQL's
// (bid_interest_tell.test.sql: a second run returns nobody); here, that the
// sender refuses while bids are off, pushes each new row once, and a run
// that finds nobody sends nothing.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import { bidsOpenMessage, bidsOpenPushEvent, tellBidInterest } from "./bid-interest.ts";
import type { Post } from "../notifications/push.ts";

const ROW_A = "00000000-0000-4000-8000-00000000a598";
const ROW_B = "00000000-0000-4000-8000-00000000b598";
const GUEST_A = "00000000-0000-4000-8000-0000000a7598";
const GUEST_B = "00000000-0000-4000-8000-0000000b7598";

type Rows = { notification_id: string; guest_id: string }[];

/** A fake admin: the flags, the tell's batches in turn, one device per
 *  guest, and a claim that is taken once per row. */
function fakeAdmin(bids: boolean, batches: Rows[]) {
  const calls: string[] = [];
  const claimed = new Set<string>();
  const result = (data: unknown) => ({ data, error: null });
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    const self = () => q;
    for (const m of ["select", "eq", "in", "update"]) q[m] = self;
    q.maybeSingle = () =>
      Promise.resolve(result(table === "app_config" ? { feature_flags: { bids }, notifications_config: {} } : null));
    q.then = (resolve: (v: unknown) => unknown) => {
      if (table === "consumer_push_tokens") return resolve(result([{ token: "ExponentPushToken[x]", locale: "en", app: null }]));
      return resolve(result(null));
    };
    return q;
  };
  const admin = {
    from: (table: string) => chain(table),
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push(name);
      if (name === "bid_interest_tell") return Promise.resolve(result(batches.shift() ?? []));
      if (name === "consumer_push_event_claim") {
        const id = String(args.p_notification_id);
        const first = !claimed.has(id);
        claimed.add(id);
        return Promise.resolve(result(first));
      }
      return Promise.resolve(result(null));
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

function fakePost() {
  const bodies: unknown[] = [];
  const post: Post = (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [{ status: "ok" }] }) });
  };
  return { post, bodies };
}

Deno.test("the push says Bid Credits are here, from Mesita, with no amount", () => {
  assertEquals(bidsOpenMessage(), { title: "Mesita", body: "Bid Credits are here. Send your first bid.", data: { kind: "bids_open" } });
  assertEquals(bidsOpenMessage("es-MX").body, "Ya llegaron los Bid Credits. Envía tu primera oferta.");
  assertEquals(bidsOpenPushEvent({ notification_id: ROW_A, guest_id: "nope" }), null);
  assertEquals(bidsOpenPushEvent({ notification_id: ROW_A, guest_id: GUEST_A })?.eventType, "bids_open");
});

Deno.test("while bids are off it writes nothing and sends nothing", async () => {
  const { admin, calls } = fakeAdmin(false, [[{ notification_id: ROW_A, guest_id: GUEST_A }]]);
  const { post, bodies } = fakePost();
  const report = await tellBidInterest(admin, post);
  assertEquals(report.ok, false);
  assertEquals(calls, []);
  assertEquals(bodies.length, 0);
});

Deno.test("each new row is pushed once; a second run finds nobody and sends nothing", async () => {
  const { admin, calls } = fakeAdmin(true, [[
    { notification_id: ROW_A, guest_id: GUEST_A },
    { notification_id: ROW_B, guest_id: GUEST_B },
  ]]);
  const { post, bodies } = fakePost();
  assertEquals(await tellBidInterest(admin, post), { ok: true, told: 2, offered: 2, more: false });
  assertEquals(bodies.length, 2);
  assertEquals(calls.filter((c) => c === "consumer_push_event_claim").length, 2);

  assertEquals(await tellBidInterest(admin, post), { ok: true, told: 0, offered: 0, more: false });
  assertEquals(bodies.length, 2);
});
