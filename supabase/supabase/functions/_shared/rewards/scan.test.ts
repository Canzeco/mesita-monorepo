// The scan's unwanted writes (MESITA-7703, MESITA-7731). The rules themselves
// are the database's and pinned in pgTAP (rewards_model.test.sql). Pinned
// here: the order of the checks, that a code that is not the card's never
// reaches a write, that each scan is ONE reward_visit and nothing else, that
// no visit counts where Rewards is off, and that what the database refused is
// never answered as counted.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { json } from "../core/http.ts";
import { mintCardCode } from "./card-code.ts";
import { redeemCard, scanCard, type ScanDeps } from "./scan.ts";
import type { MembershipRow } from "./rewards.ts";

const M = "11111111-2222-4333-8444-555555555555";
const P = "99999999-2222-4333-8444-555555555555";
const PHONE = "77777777-2222-4333-8444-555555555555";
const card = (over: Partial<MembershipRow> = {}): MembershipRow => ({
  id: M, place_id: P, consumer_id: "c", visits: 2, visits_to_fill: 5, cycle: 1, last_visit_day: null,
  full_at: null, code_epoch: 0, joined_at: "2026-12-01T00:00:00Z", left_at: null, ...over,
});
const refuse = (status: number, code: string) => json({ ok: false, code }, status);

/** `steps` is what ran, in order; `calls` the database functions called. */
function deps(row: MembershipRow | null, answer: Record<string, unknown>, over: Partial<ScanDeps> = {}) {
  const steps: string[] = [];
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const base: ScanDeps = {
    secret: () => "s",
    limit: () => Promise.resolve(null),
    readMembership: (id) => Promise.resolve(row && row.id === id ? row : null),
    ownCard: () => Promise.resolve(null),
    rewardsOn: () => Promise.resolve(true),
    readPlace: () => Promise.resolve({ id: P, name: "Casa", slug: null, photo: null, premier: false, open: true }),
    readSettings: () => Promise.resolve({ saved: true, enabled: true, visits_to_fill: 5, reward_line: "A coffee", nearby_notice: true, updated_at: null }),
    readFirstName: () => Promise.resolve("Ana"),
    rpc: (fn, args) => { calls.push({ fn, args }); return Promise.resolve(answer); },
    ...over,
  };
  const d = Object.fromEntries(Object.entries(base).map(([k, f]) => [k, (...a: unknown[]) => { steps.push(k); return (f as (...x: unknown[]) => unknown)(...a); }])) as unknown as ScanDeps;
  return { d, calls, steps };
}
const read = async (res: Response) => ({ status: res.status, body: await res.json() });

Deno.test("scan: a counted visit is one reward_visit for the card's own place, with the scanning browser", async () => {
  const { d, calls } = deps(card(), { outcome: "counted", visits: 3, visits_to_fill: 5, cycle: 1 });
  assertEquals(await read(await scanCard(d, { code: await mintCardCode("s", M, 0), scanner_id: PHONE })), { status: 200, body: {
    ok: true, outcome: "counted", place: { id: P, name: "Casa" }, guest: { first_name: "Ana" },
    visits: 3, visits_to_fill: 5, cycle: 1, full: false, reward_line: "A coffee",
  } });
  assertEquals(calls, [{ fn: "reward_visit", args: { p_membership_id: M, p_place_id: P, p_scanner_id: PHONE } }]);
});

Deno.test("scan: a missing or malformed browser number never blocks the visit", async () => {
  for (const scanner_id of [undefined, null, 7, "me", ""]) {
    const { d, calls } = deps(card(), { outcome: "counted", visits: 3, visits_to_fill: 5, cycle: 1 });
    assertEquals((await scanCard(d, { code: await mintCardCode("s", M, 0), scanner_id })).status, 200);
    assertEquals(calls[0].args.p_scanner_id, null);
  }
});

Deno.test("scan: the one-a-day and full-card answers say so and show the card unchanged", async () => {
  for (const [outcome, visits, full] of [["already_today", 3, false], ["full", 5, true], ["filled", 5, true]] as const) {
    const { d, calls } = deps(card({ visits }), { outcome, visits, visits_to_fill: 5, cycle: 1 });
    const { body } = await read(await scanCard(d, { code: await mintCardCode("s", M, 0) }));
    assertEquals([body.ok, body.outcome, body.visits, body.full], [true, outcome, visits, full]);
    assertEquals(calls.length, 1);
  }
});

Deno.test("scan: a forged code, an ended code or no card writes nothing", async () => {
  const good = await mintCardCode("s", M, 0);
  for (const [row, code, want] of [
    [card(), await mintCardCode("other-key", M, 0), [404, "card_gone"]],
    [card({ code_epoch: 1 }), good, [404, "card_gone"]],
    [null, good, [404, "card_gone"]],
    [card(), "nonsense", [404, "card_gone"]],
    [card(), null, [400, "bad_request"]],
  ] as const) {
    for (const act of [scanCard, redeemCard]) {
      const { d, calls } = deps(row, { outcome: "counted" });
      const r = await read(await act(d, { code }));
      assertEquals([r.status, r.body.code], [...want]);
      assertEquals(calls, []);
    }
  }
});

Deno.test("order: the secret, the signature, the card's limit, the card, its guest, the switch, then the write", async () => {
  const good = await mintCardCode("s", M, 0);
  const forged = await mintCardCode("other", M, 0);
  const before = ["secret", "limit", "readMembership", "ownCard"];
  const run = async (act: typeof scanCard, code: string, over: Partial<ScanDeps> = {}) => {
    const { d, steps, calls } = deps(card({ visits: 5, full_at: "t" }), { outcome: act === scanCard ? "full" : "redeemed" }, over);
    const r = await read(await act(d, { code }));
    return { r, steps, calls };
  };
  for (const act of [scanCard, redeemCard]) {
    const noKey = await run(act, good, { secret: () => refuse(503, "not_ready") });
    assertEquals([noKey.r.body.code, noKey.steps], ["not_ready", ["secret"]]);
    // A stranger's guess costs no database call and spends no card's tries.
    assertEquals((await run(act, forged)).steps, ["secret"]);
    const limited = await run(act, good, { limit: () => Promise.resolve(refuse(429, "card_scan_limit")) });
    assertEquals([limited.r.status, limited.steps], [429, ["secret", "limit"]]);
    const own = await run(act, good, { ownCard: () => Promise.resolve(refuse(403, "own_card")) });
    assertEquals([own.r.status, own.steps], [403, before]);
  }
  assertEquals((await run(scanCard, good)).steps.slice(0, 6), [...before, "rewardsOn", "rpc"]);
  // Given asks no switch: what was filled is owed.
  assertEquals((await run(redeemCard, good)).steps.slice(0, 5), [...before, "rpc"]);
});

Deno.test("scan: where Rewards is off nothing counts; a full card still says full, any other paused", async () => {
  const code = await mintCardCode("s", M, 0);
  for (const [row, outcome] of [[card(), "paused"], [card({ left_at: "t" }), "paused"], [card({ visits: 5, full_at: "t" }), "full"]] as const) {
    const { d, calls } = deps(row, { outcome: "counted" }, { rewardsOn: () => Promise.resolve(false) });
    const r = await read(await scanCard(d, { code }));
    assertEquals([r.status, r.body.outcome, r.body.visits, calls.length], [200, outcome, row.visits, 0]);
  }
});

Deno.test("scan: a switch that could not be read is try again, never off, and counts nothing", async () => {
  const { d, calls } = deps(card(), { outcome: "counted" }, { rewardsOn: () => Promise.resolve(null) });
  const r = await read(await scanCard(d, { code: await mintCardCode("s", M, 0) }));
  assertEquals([r.status, r.body.code, calls.length], [503, "try_again", 0]);
});

Deno.test("scan: a guest who left, or a card switched off, is refused, never counted", async () => {
  for (const [outcome, code] of [["left", "card_left"], ["off", "card_off"]] as const) {
    const { d } = deps(card(), { outcome });
    const r = await read(await scanCard(d, { code: await mintCardCode("s", M, 0) }));
    assertEquals([r.status, r.body.code], [409, code]);
  }
});

Deno.test("Given: redeems the cycle the staff saw, once; a card that is not full gives nothing", async () => {
  const code = await mintCardCode("s", M, 0);
  const a = deps(card({ visits: 5, full_at: "t" }), { outcome: "redeemed", visits: 0, visits_to_fill: 8, cycle: 2, given_at: "g" });
  const { body } = await read(await redeemCard(a.d, { code, cycle: 1, scanner_id: PHONE }));
  // The next cycle's number is the place's, answered by the database.
  assertEquals([body.outcome, body.visits, body.visits_to_fill, body.cycle, body.full, body.given_at], ["redeemed", 0, 8, 2, false, "g"]);
  assertEquals(a.calls, [{ fn: "reward_redeem", args: { p_membership_id: M, p_place_id: P, p_cycle: 1, p_scanner_id: PHONE } }]);

  const twice = await read(await redeemCard(deps(card(), { outcome: "already_given", visits: 0, visits_to_fill: 8, cycle: 2, given_at: "g" }).d, { code, cycle: 1 }));
  assertEquals([twice.status, twice.body.outcome, twice.body.given_at], [200, "already_given", "g"]);

  const no = await read(await redeemCard(deps(card(), { outcome: "not_full", visits: 2, visits_to_fill: 5, cycle: 1 }).d, { code }));
  assertEquals([no.status, no.body.code], [409, "not_full"]);

  for (const cycle of [0, -1, 1.5, "1", true]) {
    const b = deps(card(), { outcome: "redeemed" });
    assertEquals([(await redeemCard(b.d, { code, cycle })).status, b.steps], [400, []]);
  }
});

Deno.test("scan: an answer nobody knows is an error, never a count", async () => {
  const { d } = deps(card(), { outcome: "surprise" });
  const code = await mintCardCode("s", M, 0);
  await assertRejects(() => scanCard(d, { code }));
});
