// MESITA-7776 (privacy): what business-bid-list says of the guest on a live
// bid. A guest who bid with Show my profile off is "Private guest" and is
// never looked up. A member Social keeps Private has no Instagram username
// here: the rule is SQL's place_shown_handle, and this door only passes on
// what it answers (pgTAP pins the rule itself: place_events.test.sql its
// answers, schema_invariants.test.sql its signature and service_role grant,
// which is what the computed column needs). A viewer's answer carries the name and photo it always
// did, and no handle, visit count or spend; their read makes neither look-up.
// Nobody's answer carries an email, an age or a sex.

import { assertEquals } from "jsr:@std/assert@1";
import { bidGuest, listPlaceBids } from "./bids.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";

const PLACE = "22222222-2222-4222-8222-222222222222";
const OFF = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"; // Show my profile off
const PRIVATE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"; // profile on, Private in Social
const PUBLIC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"; // profile on, Public with a shared handle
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
];
// What SQL's place_shown_handle answers: a handle only for the Public member.
const SHOWN: Record<string, string | null> = { [OFF]: "olga.ig", [PRIVATE]: null, [PUBLIC]: "Ana.G" };

function admin() {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "app_config") return { data: { feature_flags: { bids: true }, money_config: {} } };
      if (op.table === "wallet_bids") {
        // The live read is newest first, as the door asks for it.
        return { data: op.filters["status:in"] ? [bid(3, PUBLIC, true), bid(2, PRIVATE, true), bid(1, OFF, false)] : [] };
      }
      if (op.table === "consumers") {
        const ids = (op.filters["id:in"] ?? []) as string[];
        if (op.columns?.includes("place_shown_handle")) return { data: ids.map((id) => ({ id, place_shown_handle: SHOWN[id] })) };
        return { data: NAMES.filter((c) => ids.includes(c.id)) };
      }
      return { data: null };
    },
    rpc: (name: string, args: Record<string, unknown>): FakeResult => {
      if (name === "place_customer_key") return { data: `key-${args.p_consumer_id}` };
      if (name === "place_customers") {
        // The row Customers reads, email and all; only two figures may leave.
        return args.p_customer === `key-${PUBLIC}`
          ? { data: { count: 9, owed_cents: 0, rows: [{ customer: args.p_customer, owed_cents: 0, last_seen: "2026-12-20T18:00:00+00:00", guest_name: "Ana García", guest_email: "ana@example.com", face: null, saved: true, visits: 4, spent_cents: 320_000, vouchers: 1 }], next: null } }
          : { data: { count: 9, owed_cents: 0, rows: [], next: null } };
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

Deno.test("bids: who is bidding, as the owner reads it — profile off is Private guest, a Private member has no handle, a Public one has it and their history here", async () => {
  const { a, text, live } = await read(true);
  // Oldest first: profile off, the Private member, the Public member.
  assertEquals(live[0], { private: true, label: "Private guest" });
  assertEquals(live[1], { private: false, name: "Pia P.", avatar_url: "https://img.test/pia.jpg", instagram: null, visits: 0, spent_cents: 0 });
  assertEquals(live[2], { private: false, name: "Ana G.", avatar_url: "https://img.test/ana.jpg", instagram: "ana.g", visits: 4, spent_cents: 320_000 });

  // The guest with the profile off is never looked up: no handle, no Customers read.
  const handleRead = a.ops.find((op) => op.table === "consumers" && op.columns?.includes("place_shown_handle"));
  assertEquals([...(handleRead?.filters["id:in"] as string[])].sort(), [PRIVATE, PUBLIC]);
  assertEquals(a.rpcs.filter((r) => r.name === "place_customers").map((r) => r.args.p_customer).sort(), [`key-${PRIVATE}`, `key-${PUBLIC}`]);

  // The Customers row's name and email stay behind; no age, sex or phone is read at all.
  for (const word of ["olga.ig", "ana@example.com", "García", "guest_email", "birth", "sex", "phone"]) assertEquals(text.includes(word), false, word);
  for (const op of a.ops.filter((o) => o.table === "consumers")) {
    for (const column of ["birth_year", "sex", "phone", "email"]) assertEquals(op.columns?.includes(column), false, column);
  }
});

Deno.test("bids: who is bidding, as a viewer reads it — the name and photo as before, never the handle or the spend, and neither is looked up", async () => {
  const { a, text, live } = await read(false);
  assertEquals(live[0], { private: true, label: "Private guest" });
  assertEquals(live[1], { private: false, name: "Pia P.", avatar_url: "https://img.test/pia.jpg" });
  assertEquals(live[2], { private: false, name: "Ana G.", avatar_url: "https://img.test/ana.jpg" });
  for (const word of ["instagram", "visits", "spent_cents", "ana.g", "olga.ig", "320000"]) assertEquals(text.includes(word), false, word);
  assertEquals(a.ops.some((op) => op.table === "consumers" && op.columns?.includes("place_shown_handle")), false);
  assertEquals(a.rpcs.some((r) => r.name === "place_customers" || r.name === "place_customer_key"), false);
});

Deno.test("bids: the guest's facts never ride on a private face, whatever was read", () => {
  const facts = { instagram: "ana.g", visits: 4, spent_cents: 320_000 };
  const face = { private: false as const, name: "Ana G.", avatar_url: null };
  const hidden = { private: true as const, label: "Private guest" };
  // Show my profile off, with a face and facts in hand.
  assertEquals(bidGuest({ show_profile: false, consumer_id: PUBLIC }, face, facts, true), hidden);
  // Profile on, but the name could not be read.
  assertEquals(bidGuest({ show_profile: true, consumer_id: PUBLIC }, null, facts, true), hidden);
  // A guest whose account is gone.
  assertEquals(bidGuest({ show_profile: true, consumer_id: null }, face, facts, true), hidden);
  // A viewer, with the facts in hand.
  assertEquals(bidGuest({ show_profile: true, consumer_id: PUBLIC }, face, facts, false), face);
});
