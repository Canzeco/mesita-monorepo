// One QR's unwanted writes (MESITA-8039). The card's rules are the database's
// (reward_visit, pinned in pgTAP). Pinned here: which paid bills may write to
// a card at all. A failure means a bill that is not paid counting a visit, a
// card made where Rewards is off, a card brought back to a guest who left, or
// a card made for a guest the join door would refuse.

import { assertEquals } from "jsr:@std/assert@1";
import { billVisit, type BillVisitDeps } from "./bill-visit.ts";

const BILL = "11111111-2222-4333-8444-555555555555";
const PLACE = "99999999-2222-4333-8444-555555555555";
const GUEST = "77777777-2222-4333-8444-555555555555";
const CARD = "33333333-2222-4333-8444-555555555555";

function deps(over: Partial<BillVisitDeps> = {}) {
  const calls: string[] = [];
  const changed: string[] = [];
  const d: BillVisitDeps = {
    readBill: () => Promise.resolve({ consumer_id: GUEST, place_id: PLACE, status: "paid" }),
    rewardsOn: () => Promise.resolve(true),
    readMembership: () => Promise.resolve({ id: CARD, left_at: null }),
    readGuest: () => Promise.resolve({ first_name: "Ana", birth_year: 1990, is_test_guest: false }),
    secretSet: () => true,
    rpc: (fn) => {
      calls.push(fn);
      return Promise.resolve(fn === "reward_join" ? { outcome: "joined", membership_id: CARD } : { outcome: "counted" });
    },
    changed: (id) => changed.push(id),
    ...over,
  };
  return { d, calls, changed };
}

Deno.test("a paid bill counts one visit on the guest's card", async () => {
  const { d, calls, changed } = deps();
  assertEquals(await billVisit(d, BILL), "counted");
  assertEquals(calls, ["reward_visit"]);
  assertEquals(changed, [CARD]);
});

Deno.test("a bill that is not paid writes nothing", async () => {
  for (const status of ["accepted", "sent", "cancelled", "expired"]) {
    const { d, calls } = deps({ readBill: () => Promise.resolve({ consumer_id: GUEST, place_id: PLACE, status }) });
    assertEquals(await billVisit(d, BILL), "not_paid");
    assertEquals(calls, []);
  }
  const none = deps({ readBill: () => Promise.resolve(null) });
  assertEquals(await billVisit(none.d, BILL), "no_bill");
  assertEquals(none.calls, []);
});

Deno.test("where Rewards is off or unread, nothing is written and no guest is read", async () => {
  for (const [on, outcome] of [[false, "off"], [null, "unread"]] as const) {
    let read = false;
    const { d, calls } = deps({
      rewardsOn: () => Promise.resolve(on),
      readMembership: () => { read = true; return Promise.resolve(null); },
      readGuest: () => { read = true; return Promise.resolve(null); },
    });
    assertEquals(await billVisit(d, BILL), outcome);
    assertEquals(calls, []);
    assertEquals(read, false);
  }
});

Deno.test("a guest who left stays left: paying never brings the card back", async () => {
  const { d, calls } = deps({ readMembership: () => Promise.resolve({ id: CARD, left_at: "2026-12-20T00:00:00Z" }) });
  assertEquals(await billVisit(d, BILL), "left");
  assertEquals(calls, []);
});

Deno.test("a guest with no card gets it by paying, then the visit counts", async () => {
  const { d, calls } = deps({ readMembership: () => Promise.resolve(null) });
  assertEquals(await billVisit(d, BILL), "counted");
  assertEquals(calls, ["reward_join", "reward_visit"]);
});

Deno.test("no card is made for a guest the join door would refuse", async () => {
  const noCard = { readMembership: () => Promise.resolve(null) };
  const cases: [Partial<BillVisitDeps>, string][] = [
    [{ readGuest: () => Promise.resolve({ first_name: "Ana", birth_year: 1990, is_test_guest: true }) }, "test_guest"],
    [{ readGuest: () => Promise.resolve({ first_name: "Ana", birth_year: null }) }, "no_profile"],
    [{ readGuest: () => Promise.resolve({ first_name: " ", birth_year: 1990 }) }, "no_profile"],
    [{ readGuest: () => Promise.resolve(null) }, "no_profile"],
    [{ secretSet: () => false }, "not_ready"],
  ];
  for (const [over, outcome] of cases) {
    const { d, calls } = deps({ ...noCard, ...over });
    assertEquals(await billVisit(d, BILL), outcome);
    assertEquals(calls, []);
  }
});

Deno.test("a join the database refused, or one that would bring a card back, counts nothing", async () => {
  for (const answer of [{ outcome: "off" }, { outcome: "no_guest" }, { outcome: "rejoined", membership_id: CARD }]) {
    const calls: string[] = [];
    const { d } = deps({
      readMembership: () => Promise.resolve(null),
      rpc: (fn) => { calls.push(fn); return Promise.resolve(answer); },
    });
    assertEquals(await billVisit(d, BILL), "no_card");
    assertEquals(calls, ["reward_join"]);
  }
});

Deno.test("a visit that did not count tells no wallet", async () => {
  for (const outcome of ["already_today", "full"]) {
    const { d, changed } = deps({ rpc: () => Promise.resolve({ outcome }) });
    assertEquals(await billVisit(d, BILL), outcome);
    assertEquals(changed, []);
  }
});
