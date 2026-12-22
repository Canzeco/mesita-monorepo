// The scan's unwanted writes (MESITA-7703). The rules themselves are the
// database's and pinned in pgTAP (rewards_model.test.sql): one visit a day,
// nothing on a full card, the next cycle's number. Pinned here: a code that
// is not the card's never reaches a write, each scan is ONE reward_visit and
// nothing else, and what the database refused is never answered as counted.

import { assertEquals } from "jsr:@std/assert@1";
import { mintCardCode } from "./card-code.ts";
import { redeemCard, scanCard, type ScanDeps } from "./scan.ts";
import type { MembershipRow } from "./rewards.ts";

const M = "11111111-2222-4333-8444-555555555555";
const P = "99999999-2222-4333-8444-555555555555";
const card = (over: Partial<MembershipRow> = {}): MembershipRow => ({
  id: M, place_id: P, consumer_id: "c", visits: 2, visits_to_fill: 5, cycle: 1, last_visit_day: null,
  full_at: null, code_epoch: 0, joined_at: "2026-12-01T00:00:00Z", left_at: null, ...over,
});

function deps(row: MembershipRow | null, answer: Record<string, unknown>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const d: ScanDeps = {
    secret: "s",
    readMembership: (id) => Promise.resolve(row && row.id === id ? row : null),
    readPlace: () => Promise.resolve({ id: P, name: "Casa", slug: null, photo: null, premier: false }),
    readSettings: () => Promise.resolve({ saved: true, enabled: true, visits_to_fill: 5, reward_line: "A coffee", nearby_notice: true }),
    readFirstName: () => Promise.resolve("Ana"),
    rpc: (fn, args) => { calls.push({ fn, args }); return Promise.resolve(answer); },
  };
  return { d, calls };
}

Deno.test("scan: a counted visit is one reward_visit for the card's own place", async () => {
  const { d, calls } = deps(card(), { outcome: "counted", visits: 3, visits_to_fill: 5, cycle: 1 });
  const res = await scanCard(d, await mintCardCode("s", M, 0));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), {
    ok: true, outcome: "counted", place: { id: P, name: "Casa" }, guest: { first_name: "Ana" },
    visits: 3, visits_to_fill: 5, cycle: 1, full: false, reward_line: "A coffee",
  });
  assertEquals(calls, [{ fn: "reward_visit", args: { p_membership_id: M, p_place_id: P } }]);
});

Deno.test("scan: the one-a-day and full-card answers say so and show the card unchanged", async () => {
  for (const [outcome, visits, full] of [["already_today", 3, false], ["full", 5, true], ["filled", 5, true]] as const) {
    const { d, calls } = deps(card({ visits }), { outcome, visits, visits_to_fill: 5, cycle: 1 });
    const body = await (await scanCard(d, await mintCardCode("s", M, 0))).json();
    assertEquals([body.ok, body.outcome, body.visits, body.full], [true, outcome, visits, full]);
    assertEquals(calls.length, 1);
  }
});

Deno.test("scan: a forged code, an ended code or no card writes nothing", async () => {
  const good = await mintCardCode("s", M, 0);
  for (const [row, code] of [
    [card(), await mintCardCode("other-key", M, 0)],
    [card({ code_epoch: 1 }), good],
    [null, good],
    [card(), "nonsense"],
    [card(), null],
  ] as const) {
    for (const act of [scanCard, redeemCard]) {
      const { d, calls } = deps(row, { outcome: "counted" });
      const res = await act(d, code);
      assertEquals([res.status, (await res.json()).code], [404, "card_gone"]);
      assertEquals(calls, []);
    }
  }
});

Deno.test("scan: a guest who left, or a card switched off, is refused, never counted", async () => {
  for (const [outcome, code] of [["left", "card_left"], ["off", "card_off"]] as const) {
    const { d } = deps(card(), { outcome });
    const res = await scanCard(d, await mintCardCode("s", M, 0));
    assertEquals([res.status, (await res.json()).code], [409, code]);
  }
});

Deno.test("Given: redeems a full card once; a card that is not full gives nothing", async () => {
  const code = await mintCardCode("s", M, 0);
  const a = deps(card({ visits: 5, full_at: "t" }), { outcome: "redeemed", visits: 0, visits_to_fill: 8, cycle: 2 });
  const body = await (await redeemCard(a.d, code)).json();
  // The next cycle's number is the place's, answered by the database.
  assertEquals([body.outcome, body.visits, body.visits_to_fill, body.cycle, body.full], ["redeemed", 0, 8, 2, false]);
  assertEquals(a.calls, [{ fn: "reward_redeem", args: { p_membership_id: M, p_place_id: P } }]);

  const b = deps(card(), { outcome: "not_full", visits: 2, visits_to_fill: 5 });
  const res = await redeemCard(b.d, code);
  assertEquals([res.status, (await res.json()).code], [409, "not_full"]);
});

Deno.test("scan: an answer nobody knows is an error, never a count", async () => {
  const { d } = deps(card(), { outcome: "surprise" });
  let threw = false;
  try { await scanCard(d, await mintCardCode("s", M, 0)); } catch { threw = true; }
  assertEquals(threw, true);
});
