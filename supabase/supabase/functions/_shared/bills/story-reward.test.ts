// MESITA-5960: the Story Reward's server rules, built dark behind the flag
// story_reward. Money: the tick writes credit, so every door is pinned here;
// the ledger write itself (once per bill, once a day, the lines' room, two
// ticks at once) is pinned in story_reward.test.sql and
// story_reward_concurrent.test.sql.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  billStoryDoor,
  isStoryRewardCents,
  readBillStory,
  readOfferStoryReward,
  readStoryRewardView,
  setStoryReward,
  STORY_REWARD_CENTS,
  storyCurrencyOk,
  storyRefusal,
  storyRewardOf,
  storyWindowOpen,
} from "./story-reward.ts";
import { mintScanToken } from "./scan-token.ts";
import { staffDeviceHash } from "./staff.ts";

/** The phone hash a scan token names (its jti, hashed as billStaff does). */
const phoneOf = (token: string) => staffDeviceHash(token.split(".")[3]);

const KEY = "test-service-key-5960";
const PLACE = "00000000-0000-4000-8000-000000005960";
const OTHER = "00000000-0000-4000-8000-000000015960";
const BILL_ID = "00000000-0000-4000-8000-0000000b5960";
const NOW = Date.parse("2026-12-05T20:00:00Z");
const PAID = "2026-12-05T19:00:00Z";

type Db = {
  flag: boolean | "error";
  reward?: number | null;
  bill?: Record<string, unknown> | null;
  done?: { amount_cents: number; available_at: string } | null;
  rpc?: Record<string, unknown>;
};

function fakeDb(o: Db) {
  const reads: string[] = [];
  const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const writes: Array<{ table: string; row: Record<string, unknown> }> = [];
  const bill = o.bill === undefined
    ? { id: BILL_ID, place_id: PLACE, consumer_id: "c", status: "paid", paid_at: PAID, currency: "mxn", livemode: false }
    : o.bill;
  const chain = (table: string) => {
    reads.push(table);
    const filters: Record<string, unknown> = {};
    const answer = () => {
      if (table === "app_config") {
        if (o.flag === "error") return { data: null, error: { message: "app_config down" } };
        return { data: { feature_flags: { story_reward: o.flag } }, error: null };
      }
      if (table === "place_settings") return { data: { post_reward_cents: o.reward ?? null }, error: null };
      if (table === "pay_bill_stories") return { data: o.done ?? null, error: null };
      if (table === "pay_bills") return { data: bill && filters.id === bill.id ? { ...bill } : null, error: null };
      return { data: null, error: null };
    };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "in", "gt", "order", "limit"]) q[m] = () => q;
    q.eq = (col: string, v: unknown) => {
      filters[col] = v;
      return q;
    };
    q.update = (row: Record<string, unknown>) => {
      writes.push({ table, row });
      const u: Record<string, unknown> = {};
      u.eq = () => u;
      u.select = () => Promise.resolve({ data: [{ place_id: PLACE }], error: null });
      return u;
    };
    q.maybeSingle = () => Promise.resolve(answer());
    q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, no);
    return q;
  };
  const admin = {
    from: chain,
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      return Promise.resolve({ data: o.rpc ?? { ok: true, outcome: "rewarded", amount_cents: 5000, available_at: "2026-12-05T22:00:00Z" }, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, reads, rpcs, writes };
}

/** Runs `fn` with console.log/error quiet. */
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const [log, err] = [console.log, console.error];
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = err;
  }
}

Deno.test("the amounts are Off, MX$20, MX$50 and MX$100; anything else reads Off", () => {
  assertEquals([...STORY_REWARD_CENTS], [2000, 5000, 10000]);
  for (const v of [2000, 5000, 10000]) assertEquals(isStoryRewardCents(v), true);
  for (const v of [0, 1000, 5001, "5000", null, undefined, -2000]) assertEquals(isStoryRewardCents(v), false);
  assertEquals(storyRewardOf(5000), 5000);
  assertEquals(storyRewardOf(7000), null);
  assertEquals(storyRewardOf(null), null);
  assertEquals([storyCurrencyOk("MXN"), storyCurrencyOk("mxn"), storyCurrencyOk("usd"), storyCurrencyOk(null)], [true, true, false, false]);
});

Deno.test("the tick is offered for 3 hours after the bill closed, never after", () => {
  const paid = Date.parse(PAID);
  assertEquals(storyWindowOpen(PAID, paid), true);
  assertEquals(storyWindowOpen(PAID, paid + 3 * 3600_000 - 1), true);
  assertEquals(storyWindowOpen(PAID, paid + 3 * 3600_000), false);
  assertEquals(storyWindowOpen(null, NOW), false);
  assertEquals(storyWindowOpen("not a date", NOW), false);
});

Deno.test("the door: the shape, then the token, and nothing is read before the token", async () => {
  for (const flag of [true, false, "error"] as const) {
    const db = fakeDb({ flag, reward: 5000 });
    assertEquals((await billStoryDoor(db.admin, KEY, { bill_id: "x" }, NOW)).body.code, "bad_request");
    const r = await billStoryDoor(db.admin, KEY, { bill_id: BILL_ID, place_id: PLACE, staff_token: "nope" }, NOW);
    assertEquals(r, { status: 403, body: { ok: false, code: "scan_needed", error: "Scan the guest's QR again" } });
    assertEquals(db.reads, [], `flag ${flag}: nothing read before the token`);
    assertEquals(db.rpcs, []);
  }
});

Deno.test("the door: flag off is not_available and pays nothing; an unread flag throws and pays nothing", async () => {
  const body = { bill_id: BILL_ID, place_id: PLACE, staff_token: await mintScanToken(KEY, PLACE, NOW) };
  const off = fakeDb({ flag: false, reward: 5000 });
  assertEquals(await billStoryDoor(off.admin, KEY, body, NOW), { status: 404, body: { ok: false, code: "not_available", error: "Story Reward is not on yet" } });
  assertEquals(off.rpcs, []);
  const unread = fakeDb({ flag: "error", reward: 5000 });
  await assertRejects(() => billStoryDoor(unread.admin, KEY, body, NOW), Error, "app_config");
  assertEquals(unread.rpcs, []);
});

Deno.test("the door: on, the tick goes to the database with the server's time and the token's place", async () => {
  const body = { bill_id: BILL_ID, place_id: PLACE, staff_token: await mintScanToken(KEY, PLACE, NOW), p_now: "1999-01-01T00:00:00Z" };
  const db = fakeDb({ flag: true, reward: 5000 });
  const r = await quiet(() => billStoryDoor(db.admin, KEY, body, NOW));
  assertEquals(db.rpcs, [{ fn: "pay_bill_story_reward", args: { p_bill_id: BILL_ID, p_place_id: PLACE, p_key_hash: await phoneOf(body.staff_token), p_now: new Date(NOW).toISOString() } }]);
  assertEquals(r, { status: 200, body: { ok: true, outcome: "rewarded", story: { state: "done", amount_cents: 5000, available_at: "2026-12-05T22:00:00Z" } } });
});

Deno.test("the door: a token minted on another phone (a guest's bill_id sign-in) names its own phone, and the database refuses it", async () => {
  // The waiter's phone sent the bill; the guest mints a second token for the
  // same place (service-sign-in by bill_id or their own QR). Each token names
  // a different phone: the tick carries the caller's, never the bill's.
  const waiter = await mintScanToken(KEY, PLACE, NOW);
  const guest = await mintScanToken(KEY, PLACE, NOW);
  assert((await phoneOf(waiter)) !== (await phoneOf(guest)));
  const db = fakeDb({ flag: true, reward: 10000, rpc: { ok: false, code: "not_this_phone" } });
  const r = await quiet(() => billStoryDoor(db.admin, KEY, { bill_id: BILL_ID, place_id: PLACE, staff_token: guest }, NOW));
  assertEquals(db.rpcs[0].args.p_key_hash, await phoneOf(guest));
  assertEquals(r, { status: 403, body: { ok: false, code: "not_this_phone", error: "Tick it on the phone that sent this bill" } });
});

Deno.test("the door: another place's bill is gone and never reaches the database", async () => {
  const body = { bill_id: BILL_ID, place_id: OTHER, staff_token: await mintScanToken(KEY, OTHER, NOW) };
  const db = fakeDb({ flag: true, reward: 5000 });
  assertEquals((await billStoryDoor(db.admin, KEY, body, NOW)).body.code, "gone");
  assertEquals(db.rpcs, []);
});

Deno.test("the door: every refusal of the database keeps its code, with the waiter's sentence", async () => {
  const body = { bill_id: BILL_ID, place_id: PLACE, staff_token: await mintScanToken(KEY, PLACE, NOW) };
  for (const code of ["code_needed", "not_paid", "too_late", "reward_off", "currency_unsupported", "already_today", "no_room"]) {
    const db = fakeDb({ flag: true, reward: 5000, rpc: { ok: false, code } });
    const r = await quiet(() => billStoryDoor(db.admin, KEY, body, NOW));
    assertEquals([r.status, r.body.code, r.body.ok], [409, code, false]);
    assertEquals(r.body.error, storyRefusal(code).body.error);
  }
  assertEquals(storyRefusal("not_available").status, 404);
});

Deno.test("the waiter's read: no story while the flag is off, on an unpaid bill, past the window, Off, or not MXN", async () => {
  const paid = { id: BILL_ID, place_id: PLACE, status: "paid" as const, paid_at: PAID, currency: "mxn", waiter_code_id: "w" };
  const off = fakeDb({ flag: false, reward: 5000 });
  assertEquals(await readBillStory(off.admin, paid, NOW), null);
  assertEquals(off.reads, ["app_config"], "flag off: nothing past the flag is read");
  const sent = fakeDb({ flag: true, reward: 5000 });
  assertEquals(await readBillStory(sent.admin, { ...paid, status: "sent", paid_at: null }, NOW), null);
  assertEquals(sent.reads, [], "an unpaid bill reads nothing");
  assertEquals(await readBillStory(fakeDb({ flag: true, reward: 5000 }).admin, { ...paid, currency: "usd" }, NOW), null);
  assertEquals(await readBillStory(fakeDb({ flag: true, reward: null }).admin, paid, NOW), null);
  assertEquals(await readBillStory(fakeDb({ flag: true, reward: 5000 }).admin, { ...paid, waiter_code_id: null }, NOW), null, "no waiter's code: no tick offered");
  assertEquals(await readBillStory(fakeDb({ flag: true, reward: 5000 }).admin, paid, Date.parse(PAID) + 3 * 3600_000), null);
});

Deno.test("the waiter's read: can with the place's amount, done once the bill earned it (even past the window)", async () => {
  const paid = { id: BILL_ID, place_id: PLACE, status: "paid" as const, paid_at: PAID, currency: "mxn", waiter_code_id: "w" };
  assertEquals(await readBillStory(fakeDb({ flag: true, reward: 10000 }).admin, paid, NOW), { state: "can", amount_cents: 10000, available_at: null });
  const done = { amount_cents: 2000, available_at: "2026-12-05T22:00:00Z" };
  assertEquals(await readBillStory(fakeDb({ flag: true, reward: 10000, done }).admin, paid, NOW + 9 * 3600_000), { state: "done", ...done });
});

Deno.test("the owner's setting: refused while the flag is off, outside MXN, or not one of the amounts", async () => {
  const ctx = { placeId: PLACE, userId: "u", currency: "MXN" };
  const off = fakeDb({ flag: false });
  assertEquals((await setStoryReward(off.admin, ctx, 5000)).body.code, "not_available");
  assertEquals(off.writes, []);
  const bad = fakeDb({ flag: true });
  assertEquals((await setStoryReward(bad.admin, ctx, 3000)).status, 400);
  assertEquals((await setStoryReward(bad.admin, ctx, "5000")).status, 400);
  assertEquals((await setStoryReward(bad.admin, { ...ctx, currency: "USD" }, 5000)).body.code, "currency_unsupported");
  assertEquals(bad.writes, []);
});

Deno.test("the owner's setting: an amount or Off is written with who and when", async () => {
  const ctx = { placeId: PLACE, userId: "u", currency: "MXN" };
  const db = fakeDb({ flag: true });
  const on = await quiet(() => setStoryReward(db.admin, ctx, 5000));
  assertEquals([on.status, (on.body.post_reward as { cents: unknown }).cents], [200, 5000]);
  const off = await quiet(() => setStoryReward(db.admin, ctx, null));
  assertEquals([off.status, (off.body.post_reward as { cents: unknown }).cents], [200, null]);
  assertEquals(db.writes.map((w) => [w.table, w.row.post_reward_cents, w.row.updated_by]), [["place_settings", 5000, "u"], ["place_settings", null, "u"]]);
});

Deno.test("the Offers card and the guest's Post row exist only while the flag is on, in MXN, with a reward set", async () => {
  assertEquals(await readStoryRewardView(fakeDb({ flag: false, reward: 5000 }).admin, PLACE, "MXN"), null);
  assertEquals(await readStoryRewardView(fakeDb({ flag: true, reward: 5000 }).admin, PLACE, "USD"), null);
  assertEquals(await readStoryRewardView(fakeDb({ flag: true, reward: null }).admin, PLACE, "MXN"), { cents: null, options: STORY_REWARD_CENTS });
  assertEquals(await readStoryRewardView(fakeDb({ flag: true, reward: 5000 }).admin, PLACE, "MXN"), { cents: 5000, options: STORY_REWARD_CENTS });
  assertEquals(await readOfferStoryReward(fakeDb({ flag: false, reward: 5000 }).admin, PLACE, "mxn"), null);
  assertEquals(await readOfferStoryReward(fakeDb({ flag: true, reward: null }).admin, PLACE, "mxn"), null);
  assertEquals(await readOfferStoryReward(fakeDb({ flag: true, reward: 5000 }).admin, PLACE, "usd"), null);
  assertEquals(await readOfferStoryReward(fakeDb({ flag: true, reward: 5000 }).admin, PLACE, "mxn"), { amount_cents: 5000 });
});
