// MESITA-7776 (privacy): what business-bid-list says of the guest on a live
// bid, asserted on the answer itself. A guest who bid with Show my profile off
// is "Private guest" and is never looked up. A guest whose privacy is Private
// in Social carries no Instagram username, no visit count and no spend, and
// their figures are never read: the level and the handle are SQL's
// consumer_social_level and place_shown_handle, and this door only passes on
// what they answer (pgTAP pins the rules themselves: place_events.test.sql
// their answers, schema_invariants.test.sql place_shown_handle's signature
// and service_role grant). The figures are of THIS place alone and
// come from one read whatever the number of bids. A viewer's answer carries
// the name and photo it always did, and no handle, visit count or spend; their
// read makes neither look-up. Nobody's answer carries an email, an age or a sex.

import { assertEquals } from "jsr:@std/assert@1";
import { bidGuest, listPlaceBids } from "./bids.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";

const PLACE = "22222222-2222-4222-8222-222222222222";
const OFF = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"; // Show my profile off
const PRIVATE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"; // profile on, Private in Social
const PUBLIC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"; // profile on, Public with a shared handle
const PLAIN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"; // profile on, Public, no Instagram, never paid here
const OTHER_PLACE = "33333333-3333-4333-8333-333333333333";
const NOW = Date.parse("2026-12-24T18:00:00Z");

function bid(n: number, consumerId: string, showProfile: boolean) {
  return {
    id: `0000000${n}-0000-4000-8000-000000000000`,
    consumer_id: consumerId,
    livemode: false,
    currency: "mxn",
    amount_cents: 20_000,
    start_bps: 5000,
    floor_bps: 5000,
    decay_bps_per_min: 0,
    expires_at: new Date(NOW + 5 * 60_000).toISOString(),
    show_profile: showProfile,
    card_pm_id: "pm_1",
    status: "live",
    accepted_place_id: null,
    accepted_at: null,
    accepted_bonus_bps: null,
    bonus_cents: null,
    purchase_id: null,
    failure_code: null,
    ended_at: null,
    created_at: new Date(NOW - 5 * 60_000 + n).toISOString(),
    wallet_purchases: null,
    wallet_bid_places: [{ place_id: PLACE, answer: null }],
  };
}

const NAMES = [
  { id: OFF, first_name: "Olga", last_name: "Ortiz", avatar_url: "https://img.test/olga.jpg" },
  { id: PRIVATE, first_name: "Pia", last_name: "Paz", avatar_url: "https://img.test/pia.jpg" },
  { id: PUBLIC, first_name: "Ana", last_name: "García", avatar_url: "https://img.test/ana.jpg" },
  { id: PLAIN, first_name: "Dan", last_name: "Díaz", avatar_url: null },
];
// What SQL answers of each: the level (consumer_social_level) and the handle
// (place_shown_handle, one only at the instagram level).
const LEVEL: Record<string, string> = { [OFF]: "instagram", [PRIVATE]: "private", [PUBLIC]: "instagram", [PLAIN]: "public" };
const SHOWN: Record<string, string | null> = { [OFF]: "olga.ig", [PRIVATE]: null, [PUBLIC]: "Ana.G", [PLAIN]: null };

// Every paid bill, of every place. The Private member has paid here too: if
// the door read their figures, 7 visits and 990000 would be in the answer.
const BILLS = [
  { place: PLACE, consumer_id: PUBLIC, bill_cents: 100_000, tip_cents: 10_000, refunded_cents: 0 },
  { place: PLACE, consumer_id: PUBLIC, bill_cents: 150_000, tip_cents: 0, refunded_cents: 20_000 },
  { place: PLACE, consumer_id: PUBLIC, bill_cents: 40_000, tip_cents: 5_000, refunded_cents: 0 },
  { place: PLACE, consumer_id: PUBLIC, bill_cents: 35_000, tip_cents: 0, refunded_cents: 0 },
  { place: OTHER_PLACE, consumer_id: PUBLIC, bill_cents: 777_700, tip_cents: 0, refunded_cents: 0 },
  { place: OTHER_PLACE, consumer_id: PLAIN, bill_cents: 555_500, tip_cents: 0, refunded_cents: 0 },
  ...Array.from({ length: 7 }, () => ({ place: PLACE, consumer_id: PRIVATE, bill_cents: 141_428, tip_cents: 0, refunded_cents: 0 })),
  { place: PLACE, consumer_id: OFF, bill_cents: 888_800, tip_cents: 0, refunded_cents: 0 },
];

function admin() {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "app_config") return { data: { feature_flags: { bids: true }, money_config: {} } };
      if (op.table === "wallet_bids") {
        // The live read is newest first, as the door asks for it. The Public
        // member has two bids out: one guest, still one read.
        return { data: op.filters["status:in"] ? [bid(5, PUBLIC, true), bid(4, PLAIN, true), bid(3, PUBLIC, true), bid(2, PRIVATE, true), bid(1, OFF, false)] : [] };
      }
      if (op.table === "consumers") {
        const ids = (op.filters["id:in"] ?? []) as string[];
        if (op.columns?.includes("place_shown_handle")) return { data: ids.map((id) => ({ id, consumer_social_level: LEVEL[id], place_shown_handle: SHOWN[id] })) };
        return { data: NAMES.filter((c) => ids.includes(c.id)) };
      }
      return { data: null };
    },
    rpc: (name: string, args: Record<string, unknown>): FakeResult => {
      // The place's paid bills, as SQL's place_visit_rows answers them. The
      // fake applies no `.in()`: every guest's rows of the place come back,
      // so the door must drop the ones it did not ask for.
      if (name === "place_visit_rows") {
        return { data: BILLS.filter((b) => b.place === args.p_place_id).map(({ place: _place, ...row }) => ({ ...row, guest_email: "ana@example.com" })) };
      }
      return { data: null };
    },
  });
}

// deno-lint-ignore no-explicit-any
type Listed = { live: Array<{ guest: any }> };

async function read(canAccept: boolean) {
  const a = admin();
  const res = await listPlaceBids(a.client, PLACE, { scope: "live", before: null, canAccept }, NOW);
  assertEquals(res.status, 200);
  const text = await res.text();
  return { a, text, live: (JSON.parse(text) as Listed).live.map((b) => b.guest) };
}

const NOTHING = { facts_private: true, instagram: null, visits: null, spent_cents: null };

Deno.test("bids: who is bidding, as the owner reads it — profile off is Private guest; a Private member has no handle, no visits and no spend; a Public one has their history at this place alone", async () => {
  const { a, text, live } = await read(true);
  // Every bid has its row, oldest first: profile off, the Private member,
  // the Public member, the one with nothing to show, the Public member again.
  assertEquals(live.length, 5);
  assertEquals(live[0], { private: true, label: "Private guest" });
  assertEquals(live[1], { private: false, name: "Pia P.", avatar_url: "https://img.test/pia.jpg", ...NOTHING });
  const ana = { private: false, name: "Ana G.", avatar_url: "https://img.test/ana.jpg", facts_private: false, instagram: "ana.g", visits: 4, spent_cents: 320_000 };
  assertEquals(live[2], ana);
  assertEquals(live[3], { private: false, name: "Dan D.", avatar_url: null, facts_private: false, instagram: null, visits: 0, spent_cents: 0 });
  assertEquals(live[4], ana);

  // The Private member, on the payload: their own 7 bills and MX$9,900 here are nowhere in it.
  for (const word of ["141428", "989996", "990000", "\"visits\":7"]) assertEquals(text.includes(word), false, word);
  // This place only: nothing of what anyone paid at the other place.
  for (const word of ["777700", "555500", "1097700", "\"visits\":5"]) assertEquals(text.includes(word), false, word);

  // The guest with the profile off is never looked up.
  const shownReads = a.ops.filter((op) => op.table === "consumers" && op.columns?.includes("place_shown_handle"));
  assertEquals(shownReads.length, 1);
  assertEquals([...(shownReads[0].filters["id:in"] as string[])].sort(), [PRIVATE, PUBLIC, PLAIN].sort());

  // One read of the figures for every bid, of this place, and never for the Private member.
  const visitReads = a.rpcs.filter((r) => r.name === "place_visit_rows");
  assertEquals(visitReads.length, 1);
  assertEquals(visitReads[0].args, { p_place_id: PLACE, p_livemode: false });
  assertEquals([...(visitReads[0].filters?.["consumer_id:in"] as string[])].sort(), [PUBLIC, PLAIN].sort());
  assertEquals(a.rpcs.some((r) => r.name === "place_customers" || r.name === "place_customer_key"), false);

  // The rows' email stays behind; no age, sex or phone is read at all.
  for (const word of ["olga.ig", "888800", "ana@example.com", "García", "guest_email", "birth", "sex", "phone", "social_level"]) assertEquals(text.includes(word), false, word);
  for (const op of a.ops.filter((o) => o.table === "consumers")) {
    for (const column of ["birth_year", "sex", "phone", "email"]) assertEquals(op.columns?.includes(column), false, column);
  }
});

Deno.test("bids: who is bidding — a privacy read that fails shows nobody's handle, visits or spend, and the bids still list", async () => {
  const a = admin();
  const failing = {
    from: (name: string) => {
      const q = a.client.from(name);
      const select = q.select.bind(q);
      // deno-lint-ignore no-explicit-any
      (q as any).select = (columns?: string) => {
        const chain = select(columns);
        if (name === "consumers" && columns?.includes("consumer_social_level")) {
          // deno-lint-ignore no-explicit-any
          (chain as any).then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "boom" } }).then(ok);
        }
        return chain;
      };
      return q;
    },
    rpc: a.client.rpc.bind(a.client),
  } as unknown as typeof a.client;
  const res = await listPlaceBids(failing, PLACE, { scope: "live", before: null, canAccept: true }, NOW);
  const text = await res.text();
  const live = (JSON.parse(text) as Listed).live.map((b) => b.guest);
  assertEquals(live.length, 5);
  assertEquals(live[2], { private: false, name: "Ana G.", avatar_url: "https://img.test/ana.jpg", ...NOTHING });
  for (const word of ["ana.g", "320000"]) assertEquals(text.includes(word), false, word);
  assertEquals(a.rpcs.some((r) => r.name === "place_visit_rows"), false);
});

Deno.test("bids: who is bidding, as a viewer reads it — the name and photo as before, never the handle or the spend, and neither is looked up", async () => {
  const { a, text, live } = await read(false);
  assertEquals(live[0], { private: true, label: "Private guest" });
  assertEquals(live[1], { private: false, name: "Pia P.", avatar_url: "https://img.test/pia.jpg" });
  assertEquals(live[2], { private: false, name: "Ana G.", avatar_url: "https://img.test/ana.jpg" });
  assertEquals(live[3], { private: false, name: "Dan D.", avatar_url: null });
  for (const word of ["instagram", "visits", "spent_cents", "facts_private", "ana.g", "olga.ig", "320000"]) assertEquals(text.includes(word), false, word);
  assertEquals(a.ops.some((op) => op.table === "consumers" && op.columns?.includes("place_shown_handle")), false);
  assertEquals(a.rpcs.some((r) => r.name === "place_visit_rows"), false);
});

Deno.test("bids: the guest's facts never ride on a private face, whatever was read", () => {
  const facts = { facts_private: false, instagram: "ana.g", visits: 4, spent_cents: 320_000 };
  const face = { private: false as const, name: "Ana G.", avatar_url: null };
  const hidden = { private: true as const, label: "Private guest" };
  // Show my profile off, with a face and facts in hand.
  assertEquals(bidGuest({ show_profile: false, consumer_id: PUBLIC }, face, facts, true), hidden);
  // Profile on, but the name could not be read.
  assertEquals(bidGuest({ show_profile: true, consumer_id: PUBLIC }, null, facts, true), hidden);
  // A guest whose account is gone.
  assertEquals(bidGuest({ show_profile: true, consumer_id: null }, face, facts, true), hidden);
  // A Private member, with a handle and figures in hand all the same.
  assertEquals(bidGuest({ show_profile: true, consumer_id: PUBLIC }, face, { ...facts, facts_private: true }, true), { ...face, ...NOTHING });
  // A viewer, with the facts in hand.
  assertEquals(bidGuest({ show_profile: true, consumer_id: PUBLIC }, face, facts, false), face);
});
