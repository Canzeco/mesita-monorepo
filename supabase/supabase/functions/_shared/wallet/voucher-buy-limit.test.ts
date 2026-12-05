// MESITA-5760 (money): a guest's voucher purchases in a day stop at Pato's
// number (app_limits voucher_buys_per_guest_day). The buy past it is refused
// with 429 daily_limit before Stripe is asked and before any row or hold
// opens; a retried tap (the same request_id) takes no second slot; two buys
// racing for the last slot get one yes and one no.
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
  const hits: Array<{ key: string; subject: string }> = [];
  const calls: Array<{ name: string; args: { p_key: string; p_subject: string } }> = [];
  let lock: Promise<unknown> = Promise.resolve();
  const admin = {
    rpc: (name: string, args: { p_key: string; p_subject: string }) => {
      calls.push({ name, args });
      const run = lock.then(async () => {
        const used = takes.get(args.p_subject) ?? 0;
        // A read, then a write, with a yield between: without the lock two
        // takes would both read the same count.
        await new Promise((r) => setTimeout(r, 5));
        if (used < max) {
          takes.set(args.p_subject, used + 1);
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

Deno.test("the code is a money code, and the sentence names no number", () => {
  assert(isMoneyCode("daily_limit"));
  assertEquals(/\d/.test(DAILY_LIMIT_ERROR), false);
});

Deno.test("with the limit at 2, the third buy of the day is refused with daily_limit and logged", async () => {
  const f = fakeLimits(2);
  assertEquals(await takeVoucherBuySlot(f.admin, GUEST), null);
  assertEquals(await takeVoucherBuySlot(f.admin, GUEST), null);
  const third = await refusal(await takeVoucherBuySlot(f.admin, GUEST));
  assertEquals(third.status, 429);
  assertEquals(third.body, { ok: false, code: "daily_limit", error: DAILY_LIMIT_ERROR, retry_at: "2026-12-05T20:00:00+00:00" });
  // The take is the guest's, by id, under the one key.
  for (const c of f.calls) assertEquals(c, { name: "limit_take", args: { p_key: "voucher_buys_per_guest_day", p_subject: GUEST } });
  assertEquals(f.takes.get(GUEST), 2);
  assertEquals(f.hits, [{ key: "voucher_buys_per_guest_day", subject: GUEST }]);
  // Another guest's count is their own.
  assertEquals(await takeVoucherBuySlot(f.admin, OTHER), null);
});

Deno.test("two buys racing for the last slot: one goes on, one is refused", async () => {
  const f = fakeLimits(2);
  assertEquals(await takeVoucherBuySlot(f.admin, GUEST), null);
  const [a, b] = await Promise.all([takeVoucherBuySlot(f.admin, GUEST), takeVoucherBuySlot(f.admin, GUEST)]);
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
  const res = await refusal(await takeVoucherBuySlot(broken, GUEST));
  assertEquals(res.status, 500);
  assertEquals(res.body.ok, false);
});

Deno.test("source: the slot is taken after the replay and every gate, before Stripe and before any row", async () => {
  const text = await Deno.readTextFile(new URL("./voucher-buy.ts", import.meta.url));
  const body = text.slice(text.indexOf("export async function buyVoucher("));
  const replayAt = body.indexOf("await readRequestRow(");
  const offerAt = body.indexOf("voucherOffer(admin");
  const gateAt = body.indexOf("buyRefusal(offer");
  const priceAt = body.indexOf("priceChanged(input.items");
  const takeAt = body.indexOf("await takeVoucherBuySlot(admin, userId)");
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
  assert(/const overLimit = await takeVoucherBuySlot\(admin, userId\);\s*if \(overLimit\) return overLimit;/.test(body));
});

/** limit_take with real take rows, the purchase rows by request_id, and the
 *  table reads settleVoucherBuySlot makes (wallet_purchases by request,
 *  app_limit_takes newest first, then a delete by id). */
function fakeBuyStore(max: number) {
  let nextId = 1;
  const takes: Array<{ id: number; key: string; subject: string }> = [];
  const rows = new Set<string>(); // `${consumer}:${request}`
  const hits: string[] = [];
  const admin = {
    rpc: (_name: string, args: { p_key: string; p_subject: string }) => {
      const used = takes.filter((t) => t.key === args.p_key && t.subject === args.p_subject).length;
      if (used < max) {
        takes.push({ id: nextId++, key: args.p_key, subject: args.p_subject });
        return Promise.resolve({ data: { ok: true, code: "ok", used: used + 1, max }, error: null });
      }
      hits.push(args.p_subject);
      return Promise.resolve({ data: { ok: false, code: "limit", max, retry_at: "2026-12-05T20:00:00+00:00" }, error: null });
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
        maybeSingle: () => {
          assertEquals(table, "wallet_purchases");
          const has = rows.has(`${eqs.consumer_id}:${eqs.request_id}`);
          return Promise.resolve({ data: has ? { id: "p1" } : null, error: null });
        },
        limit: () => {
          assertEquals(table, "app_limit_takes");
          const mine = takes.filter((t) => t.key === eqs.key && t.subject === eqs.subject).sort((a, b) => b.id - a.id);
          return Promise.resolve({ data: mine.slice(0, 1).map((t) => ({ id: t.id })), error: null });
        },
        // The delete by id, awaited directly.
        then: (ok: (v: unknown) => unknown) => {
          assertEquals(table, "app_limit_takes");
          const i = takes.findIndex((t) => t.id === eqs.id);
          if (i >= 0) takes.splice(i, 1);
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
 *  which writes the request's row or is refused before it, then the settle. */
async function tap(f: ReturnType<typeof fakeBuyStore>, requestId: string, writesRow: boolean): Promise<number> {
  const over = await takeVoucherBuySlot(f.admin, GUEST);
  if (over) return over.status;
  try {
    if (writesRow) f.rows.add(`${GUEST}:${requestId}`);
    return writesRow ? 200 : 502;
  } finally {
    await settleVoucherBuySlot(f.admin, GUEST, requestId);
  }
}

Deno.test("a tap refused before its row gives its slot back: the same request_id retried is not refused", async () => {
  const f = fakeBuyStore(2);
  assertEquals(await tap(f, "req-1", true), 200); // buy 1 is paid
  // Buy 2's first tap: Stripe unreachable (or card_not_found, place_cap,
  // in_progress) before any row.
  assertEquals(await tap(f, "req-2", false), 502);
  assertEquals(f.takes.length, 1, "the refused tap holds no slot");
  // The client keeps the request_id and taps again: no row, so it takes
  // again, and it is not refused.
  assertEquals(await tap(f, "req-2", true), 200);
  assertEquals(f.takes.length, 2);
  assertEquals(f.hits, []);
  // A third purchase is past the number.
  assertEquals(await tap(f, "req-3", true), 429);
  assertEquals(f.hits.length, 1);
});

Deno.test("a tap that opened its row keeps its slot", async () => {
  const f = fakeBuyStore(10);
  await tap(f, "req-a", true);
  await tap(f, "req-b", true);
  assertEquals(f.takes.length, 2);
});

Deno.test("source: every path past the take ends in settleVoucherBuySlot", async () => {
  const text = await Deno.readTextFile(new URL("./voucher-buy.ts", import.meta.url));
  const body = text.slice(text.indexOf("export async function buyVoucher("));
  const takeAt = body.indexOf("await takeVoucherBuySlot(admin, userId)");
  const tryAt = body.indexOf("try {", takeAt);
  const ownCardAt = body.indexOf("ownCard(", takeAt);
  const openAt = body.indexOf("openVoucherCard(admin", takeAt);
  const finallyAt = body.indexOf("} finally {", takeAt);
  assert(takeAt > 0 && tryAt > takeAt && tryAt < ownCardAt && ownCardAt < openAt && openAt < finallyAt, "the try opens right after the take and holds Stripe and the row");
  assert(/\} finally \{\s*await settleVoucherBuySlot\(admin, userId, requestId\);\s*\}\s*\}\s*$/.test(body));
});
