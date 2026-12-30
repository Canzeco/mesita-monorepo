// The guest's own places (MESITA-8062). Pinned: money never missing from the
// list, and nothing written by an add that refuses. The rule for which places
// are theirs, and removing one, is SQL's: supabase/tests/database/guest_own_places.test.sql.

import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { addMyPlace, type AddDeps } from "./add.ts";
import { keepPlaces, type ListFacts, myPlaces, readMyPlaces } from "./list.ts";
import type { OwnPlace } from "./own.ts";

const own = (place_id: string, over: Partial<OwnPlace> = {}): OwnPlace => ({ place_id, reasons: ["credits"], kept: "has_history", last_used_at: "2026-12-26T00:00:00Z", ...over });
const place = (id: string) => ({ id, name: id, profile_photo: null, currency: "MXN", state: "active", closed_at: null, reservations_enabled: true, reservation_target: null, phone: "+52" });

function facts(over: Partial<ListFacts> = {}): ListFacts {
  return {
    own: [own("a")], places: [place("a")], balances: [], refunds: [], settings: new Map(),
    commerce: new Set(["a"]), selling: new Set(["a"]), sending: true, ...over,
  };
}

Deno.test("credit held there is on the row, with what is on its way and what is owed back", () => {
  const [row] = myPlaces(facts({
    balances: [{ place_id: "a", currency: "mxn", spendable_cents: 700, available_cents: 1000, pending_cents: 500 }],
    refunds: [{ place_id: "a", currency: "mxn", amount_cents: 300 }],
  }));
  assertEquals([row.credits_cents, row.spendable_cents, row.pending_cents, row.refund_cents, row.currency], [1500, 700, 500, 300, "mxn"]);
});

Deno.test("credit in a currency the place no longer uses is still shown", () => {
  const [row] = myPlaces(facts({ balances: [{ place_id: "a", currency: "usd", spendable_cents: 900, available_cents: 900, pending_cents: 0 }] }));
  assertEquals([row.currency, row.credits_cents], ["usd", 900]);
});

Deno.test("an own place that was not read fails the list: it is never dropped from it", () => {
  assertThrows(() => myPlaces(facts({ places: [] })), Error, "was not read");
});

Deno.test("No active account: no Pay Bill, no Buy, and the credit stays on the row", () => {
  const balances = [{ place_id: "a", currency: "mxn", spendable_cents: 700, available_cents: 700, pending_cents: 0 }];
  const [ended] = myPlaces(facts({ balances, commerce: new Set(), selling: new Set() }));
  assertEquals([ended.pay_bill, ended.buy, ended.credits_cents], [false, false, 700]);
  const [off] = myPlaces(facts({ settings: new Map([["a", { admin_pay_off: true }]]) }));
  assertEquals(off.pay_bill, false);
});

Deno.test("a cut list keeps the places holding credit, in the same order", () => {
  const all = ["a", "b", "c", "d"].map((id) => own(id));
  assertEquals(keepPlaces(all, new Set(["d"]), 2).map((o) => o.place_id), ["a", "d"]);
});

// ── The whole read ──────────────────────────────────────────────────────────

/** A database holding these rows; a name in `down` fails. */
function db(rows: Record<string, unknown[]>, down: string[] = []): SupabaseClient {
  const query = (name: string, one = false): unknown =>
    new Proxy({}, {
      get(_t, key) {
        if (key !== "then") return () => query(name, one || key === "maybeSingle" || key === "single");
        const data = rows[name] ?? [];
        const answer = down.includes(name) ? { data: null, error: { message: "down" } } : { data: one ? data[0] ?? null : data, error: null };
        return (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(answer).then(ok, no);
      },
    });
  return { from: (table: string) => query(table), rpc: (fn: string) => query(fn) } as unknown as SupabaseClient;
}
const HELD = {
  guest_own_places: [own("a"), own("b", { reasons: ["added"], kept: null })],
  wallet_balances: [{ place_id: "a", currency: "mxn", spendable_cents: 700, available_cents: 1000, pending_cents: 500 }],
  places: [place("a"), place("b")],
  place_settings: [{ place_id: "a", admin_pay_off: false }, { place_id: "b", admin_pay_off: false }],
  place_credit_lines: [{ place_id: "a" }],
};
const read = async (down: string[] = [], rows: Record<string, unknown[]> = HELD) =>
  (await readMyPlaces(db(rows, down), "guest")).map((r) => [r.place_id, r.credits_cents, r.can_remove, r.pay_bill]);

Deno.test("the list with credits, with an added place, and with neither", async () => {
  assertEquals(await read(), [["a", 1500, false, true], ["b", 0, true, false]]);
  assertEquals(await read([], {}), []);
});

Deno.test("a read that only turns a button on never loses the list or its credit", async () => {
  for (const down of ["place_settings", "place_credit_lines", "place_payment_accounts", "place_credit_room_batch", "app_config", "wallet_purchases"]) {
    assertEquals((await read([down])).map((r) => r.slice(0, 2)), [["a", 1500], ["b", 0]], down);
  }
  // Pay Bill's switch unread is off, never on.
  assertEquals((await read(["place_settings"]))[0][3], false);
});

Deno.test("a read of what the guest holds fails the list: never an empty one, never a zero", async () => {
  for (const down of ["guest_own_places", "wallet_balances", "commerce_refund_facts", "places"]) {
    await assertRejects(() => read([down]), Error, undefined, down);
  }
});

Deno.test("the visits card is never read, and its fields stay empty for older apps", async () => {
  const rows = await readMyPlaces(db(HELD, ["reward_memberships", "place_rewards"]), "guest");
  assertEquals(rows.map((r) => [r.visits, r.visits_goal, r.reward_line, r.card_owed]), [[null, null, null, false], [null, null, null, false]]);
});

// ── Adding ──────────────────────────────────────────────────────────────────

const yes = () => Promise.resolve(true);
const no = () => Promise.resolve(false);

async function add(over: Partial<AddDeps> = {}) {
  let pins = 0;
  const { res } = await addMyPlace({
    readPlace: () => Promise.resolve({ place_id: "a", name: "A", photo_url: null }),
    acceptsPrepayments: yes,
    isOwn: no,
    commerceEnded: no,
    pin: () => (pins++, Promise.resolve(true)),
    ...over,
  });
  const b = await res.json();
  return [res.status, b.code ?? b.outcome, pins];
}

Deno.test("a place that accepts prepayments is added; asked again, it is already there", async () => {
  assertEquals(await add(), [200, "added", 1]);
  assertEquals(await add({ pin: no }), [200, "already", 0]);
});

Deno.test("every refusal writes nothing", async () => {
  assertEquals(await add({ readPlace: () => Promise.resolve(null) }), [404, "place_not_found", 0]);
  assertEquals(await add({ acceptsPrepayments: no }), [409, "place_has_no_card", 0]);
  assertEquals(await add({ acceptsPrepayments: no, commerceEnded: yes }), [409, "commerce_account_terminated", 0]);
});

Deno.test("a place already theirs answers 200 when it accepts no prepayments", async () => {
  assertEquals(await add({ acceptsPrepayments: no, isOwn: yes, commerceEnded: yes }), [200, "already", 0]);
});
