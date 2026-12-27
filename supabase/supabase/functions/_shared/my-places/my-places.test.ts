// The guest's own places (MESITA-8062). Pinned: money never missing from the
// list, and nothing written by an add that refuses. The rule for which places
// are theirs, and removing one, is SQL's: supabase/tests/database/guest_own_places.test.sql.

import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { json } from "../core/http.ts";
import { addMyPlace, type AddDeps } from "./add.ts";
import { keepPlaces, type ListFacts, myPlaces } from "./list.ts";
import type { OwnPlace } from "./own.ts";

const own = (place_id: string, over: Partial<OwnPlace> = {}): OwnPlace => ({ place_id, reasons: ["credits"], kept: "has_history", last_used_at: "2026-12-26T00:00:00Z", ...over });
const place = (id: string) => ({ id, name: id, profile_photo: null, currency: "MXN", state: "active", closed_at: null, reservations_enabled: true, reservation_target: null, phone: "+52" });

function facts(over: Partial<ListFacts> = {}): ListFacts {
  return {
    own: [own("a")], places: [place("a")], balances: [], refunds: [], cards: [], rewardLines: new Map(), settings: new Map(),
    commerce: new Set(["a"]), selling: new Set(["a"]), sending: true, capabilities: { payments: true, reservations: true }, ...over,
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

Deno.test("Payments hidden, or no active account: no Pay Bill, no Buy, and the credit stays on the row", () => {
  const balances = [{ place_id: "a", currency: "mxn", spendable_cents: 700, available_cents: 700, pending_cents: 0 }];
  const [hidden] = myPlaces(facts({ balances, capabilities: { payments: false, reservations: true } }));
  assertEquals([hidden.pay_bill, hidden.buy, hidden.gift, hidden.credits_cents], [false, false, false, 700]);
  const [ended] = myPlaces(facts({ balances, commerce: new Set(), selling: new Set() }));
  assertEquals([ended.pay_bill, ended.buy, ended.credits_cents], [false, false, 700]);
  const [off] = myPlaces(facts({ settings: new Map([["a", { admin_pay_off: true }]]) }));
  assertEquals(off.pay_bill, false);
});

Deno.test("a left card is not shown, but a full one is still owed", () => {
  const card = { place_id: "a", visits: 3, visits_to_fill: 5, full_at: null, left_at: "2026-12-01T00:00:00Z" };
  assertEquals(myPlaces(facts({ cards: [card] }))[0].visits, null);
  const [full] = myPlaces(facts({ own: [own("a", { reasons: ["card_owed"], kept: "card_owed" })], cards: [{ ...card, visits: 5, full_at: "2026-12-01T00:00:00Z" }] }));
  assertEquals([full.visits, full.card_owed, full.can_remove], [5, true, false]);
});

Deno.test("a cut list keeps the places holding credit, in the same order", () => {
  const all = ["a", "b", "c", "d"].map((id) => own(id));
  assertEquals(keepPlaces(all, new Set(["d"]), 2).map((o) => o.place_id), ["a", "d"]);
});

// ── Adding ──────────────────────────────────────────────────────────────────

function door(over: Partial<AddDeps> = {}) {
  const writes: string[] = [];
  const deps: AddDeps = {
    readPlace: () => Promise.resolve({ place_id: "a", name: "A", photo_url: null }),
    creditsOn: () => Promise.resolve(true),
    visitsOn: () => Promise.resolve(true),
    isMember: () => Promise.resolve(false),
    isOwn: () => Promise.resolve(false),
    commerceEnded: () => Promise.resolve(false),
    checkJoin: () => Promise.resolve("key"),
    pin: () => (writes.push("pin"), Promise.resolve(true)),
    join: () => (writes.push("join"), Promise.resolve({ outcome: "joined" })),
    ...over,
  };
  return { deps, writes };
}
async function add(over: Partial<AddDeps> = {}, testGuest = false) {
  const { deps, writes } = door(over);
  const { res } = await addMyPlace(deps, { testGuest });
  const b = await res.json();
  return { status: res.status, writes, code: b.code, outcome: b.outcome, cards: [b.credits_card, b.visits_card], retryable: b.retryable };
}
const refusal = (code: string, status: number) => () => Promise.resolve(json({ ok: false, code, error: "x" }, status));
const off = () => Promise.resolve(false);

Deno.test("both cards added; asked again, both are already there", async () => {
  assertEquals(await add(), { status: 200, writes: ["pin", "join"], code: undefined, outcome: "added", cards: ["added", "added"], retryable: undefined });
  const again = await add({ pin: () => Promise.resolve(false), isMember: () => Promise.resolve(true) });
  assertEquals([again.status, again.outcome, again.cards], [200, "already", ["already", "already"]]);
});

Deno.test("every refusal writes nothing", async () => {
  const cases: [string, number, Partial<AddDeps>][] = [
    ["place_not_found", 404, { readPlace: () => Promise.resolve(null) }],
    ["try_again", 503, { visitsOn: () => Promise.resolve(null) }],
    ["place_has_no_card", 409, { creditsOn: off, visitsOn: off }],
    ["commerce_account_terminated", 409, { creditsOn: off, visitsOn: off, commerceEnded: () => Promise.resolve(true) }],
    ["profile_needed", 409, { checkJoin: refusal("profile_needed", 409) }],
    ["not_ready", 503, { creditsOn: off, checkJoin: refusal("not_ready", 503) }],
  ];
  for (const [code, status, over] of cases) {
    const r = await add(over);
    assertEquals([r.code, r.status, r.writes], [code, status, []], code);
  }
});

Deno.test("with credits, a visits card that cannot be made yet stops nothing", async () => {
  const r = await add({ checkJoin: refusal("not_ready", 503) });
  assertEquals([r.status, r.writes, r.cards], [200, ["pin"], ["added", "not_ready"]]);
});

Deno.test("the visits card failing after the pin says what was written, and to ask again", async () => {
  const r = await add({ join: () => Promise.reject(new Error("down")) });
  assertEquals([r.status, r.code, r.cards, r.retryable], [500, "visits_card_failed", ["added", "not_ready"], true]);
});

Deno.test("a place already theirs answers 200 with both products off", async () => {
  const r = await add({ creditsOn: off, visitsOn: off, isOwn: () => Promise.resolve(true), commerceEnded: () => Promise.resolve(true) });
  assertEquals([r.status, r.outcome, r.writes], [200, "already", []]);
});

Deno.test("the test guest never joins a visits card", async () => {
  const r = await add({}, true);
  assertEquals([r.status, r.writes, r.cards], [200, ["pin"], ["added", "off"]]);
});
