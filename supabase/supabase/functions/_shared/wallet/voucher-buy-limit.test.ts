// MESITA-5760 (money): a guest's voucher purchases in a day stop at Pato's
// number (app_limits voucher_buys_per_guest_day). The buy past it is refused
// with 429 daily_limit before Stripe is asked and before any row or hold
// opens; a retried tap (the same request_id) takes no second slot; two buys
// racing for the last slot get one yes and one no; two taps of one purchase
// (one request_id) at the same moment spend one slot (MESITA-5896).
//
// The count and its lock are limit_take's (pinned against a real database by
// tests/database/app_limits_concurrent.test.sql). Here a fake limit_take with
// the same rule and the same per-subject lock stands in for it, and the order
// of buyVoucher's steps is pinned by its source, as voucher-in-flight.test.ts
// pins the replay.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { DAILY_LIMIT_ERROR, settleVoucherBuySlot, takeVoucherBuySlot } from "./voucher-buy.ts";
import { isMoneyCode } from "./money-codes.ts";

const GUEST = "00000000-0000-4000-8000-00000000c576";
const OTHER = "00000000-0000-4000-8000-00000000d576";

/** limit_take as the migration writes it, for one key: max takes a subject,
 *  each take waiting for the one before it (the advisory lock). */
function fakeLimits(max: number) {
  const takes = new Map<string, number>();
  const refs = new Set<string>();
  const hits: Array<{ key: string; subject: string }> = [];
  const calls: Array<{ name: string; args: { p_key: string; p_subject: string; p_ref?: string } }> = [];
  let lock: Promise<unknown> = Promise.resolve();
  const admin = {
    rpc: (name: string, args: { p_key: string; p_subject: string; p_ref?: string }) => {
      calls.push({ name, args });
      const run = lock.then(async () => {
        const used = takes.get(args.p_subject) ?? 0;
        // A read, then a write, with a yield between: without the lock two
        // takes would both read the same count.
        await new Promise((r) => setTimeout(r, 5));
        // MESITA-5896: the same act again takes nothing.
        const act = args.p_ref ? `${args.p_subject}:${args.p_ref}` : null;
        if (act && refs.has(act)) return { data: { ok: true, code: "again", used, max }, error: null };
        if (used < max) {
          takes.set(args.p_subject, used + 1);
          if (act) refs.add(act);
          return { data: { ok: true, code: "ok", used: used + 1, max }, error: null };
        }
        hits.push({ key: args.p_key, subject: args.p_subject });
        return { data: { ok: false, code: "limit", max, retry_at: "2026-12-05T20:00:00+00:00" }, error: null };
      });
      lock = run.catch(() => undefined);
      return run;
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  return { admin, takes, hits, calls };
}

async function refusal(res: Response | null) {
  assert(res, "the buy was refused");
  return { status: res.status, body: await res.json() };
}

const req = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

Deno.test("the code is a money code, and the sentence names no number", () => {
  assert(isMoneyCode("daily_limit"));
  assertEquals(/\d/.test(DAILY_LIMIT_ERROR), false);
});

Deno.test("with the limit at 2, the third buy of the day is refused with daily_limit and logged", async () => {
  const f = fakeLimits(2);
  assertEquals(await takeVoucherBuySlot(f.admin, GUEST, req(1)), null);
  assertEquals(await takeVoucherBuySlot(f.admin, GUEST, req(2)), null);
  const third = await refusal(await takeVoucherBuySlot(f.admin, GUEST, req(3)));
  assertEquals(third.status, 429);
  assertEquals(third.body, { ok: false, code: "daily_limit", error: DAILY_LIMIT_ERROR, retry_at: "2026-12-05T20:00:00+00:00" });
  // The take is the guest's, by id, under the one key, for its request_id.
  f.calls.forEach((c, i) => assertEquals(c, { name: "limit_take", args: { p_key: "voucher_buys_per_guest_day", p_subject: GUEST, p_ref: req(i + 1) } }));
  assertEquals(f.takes.get(GUEST), 2);
  assertEquals(f.hits, [{ key: "voucher_buys_per_guest_day", subject: GUEST }]);
  // Another guest's count is their own.
  assertEquals(await takeVoucherBuySlot(f.admin, OTHER, req(4)), null);
});

Deno.test("two buys racing for the last slot: one goes on, one is refused", async () => {
  const f = fakeLimits(2);
  assertEquals(await takeVoucherBuySlot(f.admin, GUEST, req(1)), null);
  const [a, b] = await Promise.all([takeVoucherBuySlot(f.admin, GUEST, req(2)), takeVoucherBuySlot(f.admin, GUEST, req(3))]);
  const answers = [a, b];
  assertEquals(answers.filter((r) => r === null).length, 1, "exactly one buy goes on");
  const refused = await refusal(answers.find((r) => r !== null) ?? null);
  assertEquals([refused.status, refused.body.code], [429, "daily_limit"]);
  assertEquals(f.takes.get(GUEST), 2);
  assertEquals(f.hits.length, 1);
});

Deno.test("a take that could not be asked never lets the buy go on", async () => {
  const broken = {
    rpc: () => Promise.resolve({ data: null, error: { message: "connection reset" } }),
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  const res = await refusal(await takeVoucherBuySlot(broken, GUEST, req(1)));
  assertEquals(res.status, 500);
  assertEquals(res.body.ok, false);
  // A request_id that is not a uuid is never sent, never allowed.
  const f = fakeLimits(10);
  assertEquals((await refusal(await takeVoucherBuySlot(f.admin, GUEST, "not-a-uuid"))).status, 500);
  assertEquals(f.calls.length, 0);
});

Deno.test("source: the slot is taken after the replay and every gate, before Stripe and before any row", async () => {
  const text = await Deno.readTextFile(new URL("./voucher-buy.ts", import.meta.url));
  const body = text.slice(text.indexOf("export async function buyVoucher("));
  const replayAt = body.indexOf("await readRequestRow(");
  const offerAt = body.indexOf("voucherOffer(admin");
  const gateAt = body.indexOf("buyRefusal(offer");
  const priceAt = body.indexOf("priceChanged(input.items");
  const takeAt = body.indexOf("await takeVoucherBuySlot(admin, userId, requestId)");
  const openAt = body.indexOf("openVoucherCard(admin");
  for (const [name, at] of Object.entries({ replayAt, offerAt, gateAt, priceAt, takeAt, openAt })) assert(at > 0, `buyVoucher keeps ${name}`);
  // A retried tap (the same request_id) is the replay: it answers before the
  // take, so it never takes a second slot.
  assert(replayAt < offerAt && body.slice(replayAt, offerAt).includes("takeVoucherBuySlot") === false, "the replay takes no slot");
  assert(gateAt < takeAt && priceAt < takeAt, "a buy the gates refuse takes no slot");
  assert(takeAt < openAt, "the slot is taken before any row or hold opens");
  // Between the end of the replay and the take, nothing asks Stripe.
  const beforeTake = body.slice(offerAt, takeAt);
  for (const word of ["stripeClient(", "ownCard(", "stripe.", "openVoucherCard(", "runVoucherCard("]) {
    assertEquals(beforeTake.includes(word), false, `${word} must come after the daily limit`);
  }
  // The refusal returns before anything else runs.
  assert(/const overLimit = await takeVoucherBuySlot\(admin, userId, requestId\);\s*if \(overLimit\) return overLimit;/.test(body));
});

/** limit_take with real take rows (each with its act, the request_id), the
 *  purchase rows by request_id, and the table reads settleVoucherBuySlot
 *  makes (wallet_purchases by request, then app_limit_takes deleted by the
 *  request's ref). Each call yields once, so taps run side by side really
 *  interleave; the take itself is atomic, as limit_take's lock makes it. */
function fakeBuyStore(max: number) {
  let nextId = 1;
  const takes: Array<{ id: number; key: string; subject: string; ref: string | null }> = [];
  const rows = new Set<string>(); // `${consumer}:${request}`
  const hits: string[] = [];
  const tick = () => new Promise((r) => setTimeout(r, 1));
  const admin = {
    rpc: async (_name: string, args: { p_key: string; p_subject: string; p_ref?: string }) => {
      await tick();
      const mine = takes.filter((t) => t.key === args.p_key && t.subject === args.p_subject);
      if (args.p_ref && mine.some((t) => t.ref === args.p_ref)) {
        return { data: { ok: true, code: "again", used: mine.length, max }, error: null };
      }
      if (mine.length < max) {
        takes.push({ id: nextId++, key: args.p_key, subject: args.p_subject, ref: args.p_ref ?? null });
        return { data: { ok: true, code: "ok", used: mine.length + 1, max }, error: null };
      }
      hits.push(args.p_subject);
      return { data: { ok: false, code: "limit", max, retry_at: "2026-12-05T20:00:00+00:00" }, error: null };
    },
    from: (table: string) => {
      const eqs: Record<string, unknown> = {};
      const q = {
        select: () => q,
        order: () => q,
        delete: () => q,
        eq: (col: string, v: unknown) => {
          eqs[col] = v;
          return q;
        },
        maybeSingle: async () => {
          assertEquals(table, "wallet_purchases");
          await tick();
          const has = rows.has(`${eqs.consumer_id}:${eqs.request_id}`);
          return { data: has ? { id: "p1" } : null, error: null };
        },
        // The delete, awaited directly: every take that matches each eq.
        then: (ok: (v: unknown) => unknown) => {
          assertEquals(table, "app_limit_takes");
          assert("ref" in eqs, "a buy gives back its own request's take, never another purchase's");
          for (let i = takes.length - 1; i >= 0; i--) {
            const t = takes[i] as Record<string, unknown>;
            if (Object.entries(eqs).every(([k, v]) => t[k] === v)) takes.splice(i, 1);
          }
          return Promise.resolve({ error: null }).then(ok);
        },
      };
      return q;
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  return { admin, takes, rows, hits };
}

/** One tap as buyVoucher runs it past the replay: the take, then the rest,
 *  which writes the request's row or is refused before it (a second tap of
 *  a request whose row another tap wrote is refused `in_progress`), then the
 *  settle. */
async function tap(f: ReturnType<typeof fakeBuyStore>, requestId: string, writesRow: boolean): Promise<number> {
  const over = await takeVoucherBuySlot(f.admin, GUEST, requestId);
  if (over) return over.status;
  try {
    await new Promise((r) => setTimeout(r, 1));
    const row = `${GUEST}:${requestId}`;
    if (!writesRow) return 502;
    if (f.rows.has(row)) return 409;
    f.rows.add(row);
    return 200;
  } finally {
    await settleVoucherBuySlot(f.admin, GUEST, requestId);
  }
}

Deno.test("a tap refused before its row gives its slot back: the same request_id retried is not refused", async () => {
  const f = fakeBuyStore(2);
  assertEquals(await tap(f, req(1), true), 200); // buy 1 is paid
  // Buy 2's first tap: Stripe unreachable (or card_not_found, place_cap,
  // in_progress) before any row.
  assertEquals(await tap(f, req(2), false), 502);
  assertEquals(f.takes.length, 1, "the refused tap holds no slot");
  // The client keeps the request_id and taps again: no row, so it takes
  // again, and it is not refused.
  assertEquals(await tap(f, req(2), true), 200);
  assertEquals(f.takes.length, 2);
  assertEquals(f.hits, []);
  // A third purchase is past the number.
  assertEquals(await tap(f, req(3), true), 429);
  assertEquals(f.hits.length, 1);
});

Deno.test("a tap that opened its row keeps its slot", async () => {
  const f = fakeBuyStore(10);
  await tap(f, req(1), true);
  await tap(f, req(2), true);
  assertEquals(f.takes.length, 2);
});

Deno.test("MESITA-5896: two taps of one request_id at the same moment spend one slot", async () => {
  const f = fakeBuyStore(10);
  // Both pass the replay (no row yet) and reach the take together; one
  // writes the purchase row, the other is refused in_progress.
  const answers = await Promise.all([tap(f, req(1), true), tap(f, req(1), true)]);
  assertEquals(answers.sort(), [200, 409]);
  assertEquals(f.takes.length, 1, "one purchase, one slot");
  assertEquals(f.takes[0].ref, req(1));
  // The guest's next purchase takes the second slot, not the third.
  assertEquals(await tap(f, req(2), true), 200);
  assertEquals(f.takes.length, 2);
});

Deno.test("MESITA-5896: two taps of one request_id on the last slot: the second is not refused", async () => {
  const f = fakeBuyStore(1);
  const answers = await Promise.all([tap(f, req(1), true), tap(f, req(1), true)]);
  assertEquals(answers.sort(), [200, 409], "no daily_limit for the purchase's own second tap");
  assertEquals(f.hits, []);
  assertEquals(f.takes.length, 1);
});

Deno.test("MESITA-5896: two taps of one request_id both refused before the row leave no slot taken", async () => {
  const f = fakeBuyStore(10);
  await tap(f, req(1), true);
  await Promise.all([tap(f, req(2), false), tap(f, req(2), false)]);
  assertEquals(f.takes.map((t) => t.ref), [req(1)], "the give-back takes the request's own take, never the paid one");
});

Deno.test("source: every path past the take ends in settleVoucherBuySlot", async () => {
  const text = await Deno.readTextFile(new URL("./voucher-buy.ts", import.meta.url));
  const body = text.slice(text.indexOf("export async function buyVoucher("));
  const takeAt = body.indexOf("await takeVoucherBuySlot(admin, userId, requestId)");
  const tryAt = body.indexOf("try {", takeAt);
  const ownCardAt = body.indexOf("ownCard(", takeAt);
  const openAt = body.indexOf("openVoucherCard(admin", takeAt);
  const finallyAt = body.indexOf("} finally {", takeAt);
  assert(takeAt > 0 && tryAt > takeAt && tryAt < ownCardAt && ownCardAt < openAt && openAt < finallyAt, "the try opens right after the take and holds Stripe and the row");
  assert(/\} finally \{\s*await settleVoucherBuySlot\(admin, userId, requestId\);\s*\}\s*\}\s*$/.test(body));
});
