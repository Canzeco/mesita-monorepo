// The credit line request at its door (MESITA-5633): sendCreditLineRequest
// over a fake database, with the real onboarding reader and the
// real requestCreditLine between them. The pure guards are pinned in
// credit-line-request.test.ts; this pins the wiring: which onboarding step
// feeds which guard, and that a replay answers before the onboarding read.
// Money path: a wrong wire lets a place request a line with no signature.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { ReadEnv } from "../integrations/stripe/stripe.ts";
import { type CreditAccountTerms, LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";
import { SEEDED, storedTerms } from "./credit-account-terms.fixtures.ts";
import { CREDIT_TERMS_VERSION } from "./credit-lines.ts";
import { sendCreditLineRequest } from "./credit-line-send.ts";

const PLACE = "33333333-3333-4333-8333-333333333333";
const REQ = "11111111-1111-4111-8111-111111111111";
const USER = { id: "55555555-5555-4555-8555-555555555555", email: "owner@example.com" } as unknown as AuthedUser;
const TEST_MODE: ReadEnv = (name) => ({ PAYMENTS_STRIPE_MODE: "test" } as Record<string, string>)[name];
const BOOM = { message: "boom" };

type Line = Record<string, unknown> & { request_id: string; status: string; livemode: boolean };
type World = {
  account?: { charges_enabled: boolean; livemode: boolean } | null;
  accountError?: boolean;
  contract?: { signed_at: string; terms_version: string } | null;
  contractError?: boolean;
  /** The newest stored Commerce account terms version (MESITA-5709); default the seed. */
  terms?: CreditAccountTerms;
  lines?: Line[];
  /** Another call stores this line between this call's lookup and its insert. */
  racer?: Line;
  /** MESITA-5766: credit_requests_per_place_month's number; none allows all. */
  limit?: number;
  /** limit_take cannot be asked. */
  limitError?: boolean;
  /** MESITA-5895: another request of the place goes pending between this
   *  call's pending read and its insert (the one-pending index refuses it). */
  pendingRacer?: Line;
  /** MESITA-5895: the insert fails outright. */
  insertError?: boolean;
};

const SIGNED = { signed_at: "2026-12-01T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION };
const CHARGING = { charges_enabled: true, livemode: false };

/** The tables the door reads and the one it writes. The place is a USD
 *  place, so the rate is the identity and no rate table is read. */
function fake(world: World) {
  const state = {
    account: world.account ?? null,
    lines: [...(world.lines ?? [])],
    inserts: [] as Line[],
    /** Inserts the unique key on request_id refused. */
    refused: 0,
    onboardingReads: 0,
    /** MESITA-5766: limit_take's calls, its allowed takes and its hits. */
    limitCalls: [] as unknown[],
    takes: 0,
    hits: 0,
    /** MESITA-5895: slots given back (app_limit_takes rows deleted). */
    givenBack: 0,
  };
  const client = {
    // limit_take, as the migration answers it, counting this place's takes.
    rpc: (fn: string, args: unknown) => {
      if (fn !== "limit_take") throw new Error(`unexpected rpc ${fn}`);
      state.limitCalls.push(args);
      if (world.limitError) return Promise.resolve({ data: null, error: BOOM });
      if (world.limit === undefined || state.takes < world.limit) {
        state.takes++;
        return Promise.resolve({ data: { ok: true, code: "ok" }, error: null });
      }
      state.hits++;
      return Promise.resolve({ data: { ok: false, code: "limit", max: world.limit, retry_at: "2027-01-03T12:00:00Z" }, error: null });
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      let insert: Line | null = null;
      let deleting = false;
      let patch: { charges_enabled: boolean; livemode: boolean } | null = null;
      const answer = (): { data: unknown; error: { message: string } | null } => {
        switch (table) {
          case "places":
            return { data: { id: PLACE, currency: "USD" }, error: null };
          case "credit_account_terms":
            return { data: world.terms ?? SEEDED, error: null };
          case "credit_terms":
            return { data: { version: CREDIT_TERMS_VERSION, text: "terms", sha256: "a".repeat(64) }, error: null };
          case "cashback_defaults":
            return { data: { voucher_fee_min_bps: 200, voucher_fee_max_bps: 1000, voucher_fee_bps: 500 }, error: null };
          case "place_payment_accounts":
            if (patch) {
              state.account = { charges_enabled: patch.charges_enabled, livemode: patch.livemode };
              return { data: null, error: null };
            }
            state.onboardingReads++;
            if (world.accountError) return { data: null, error: BOOM };
            return { data: state.account ? { place_id: PLACE, stripe_account_id: "acct_1", ...state.account } : null, error: null };
          case "loyalty_cards_contracts":
            state.onboardingReads++;
            return world.contractError ? { data: null, error: BOOM } : { data: world.contract ?? null, error: null };
          // MESITA-5895: limitGiveBack reads the newest take and deletes it.
          case "app_limit_takes":
            if (deleting) {
              state.takes--;
              state.givenBack++;
              return { data: null, error: null };
            }
            return { data: state.takes > 0 ? [{ id: state.takes }] : [], error: null };
          case "place_credit_lines": {
            if (insert && world.insertError) return { data: null, error: BOOM };
            if (insert && world.pendingRacer && !state.lines.includes(world.pendingRacer)) {
              state.lines.push(world.pendingRacer);
              const error = { code: "23505", message: 'duplicate key value violates unique constraint "place_credit_lines_one_pending"' };
              return { data: null, error };
            }
            if (insert && world.racer && !state.lines.includes(world.racer)) {
              state.lines.push(world.racer);
              const error = { code: "23505", message: 'duplicate key value violates unique constraint "place_credit_lines_request_id_key"' };
              return { data: null, error };
            }
            if (insert && state.lines.some((l) => l.request_id === insert?.request_id)) {
              state.refused++;
              const error = { code: "23505", message: 'duplicate key value violates unique constraint "place_credit_lines_request_id_key"' };
              return { data: null, error };
            }
            if (insert) {
              const line = { id: "44444444-4444-4444-8444-444444444444", signed_at: "2026-12-04T12:00:00Z", ...insert };
              state.inserts.push(line);
              state.lines.push(line);
              return { data: line, error: null };
            }
            // The waiting read, a request pending or an approved limit not
            // live yet, as a list.
            if ("or" in filters) {
              return {
                data: state.lines.filter((l) =>
                  l.livemode === filters.livemode &&
                  (l.status === "pending" || (l.status === "approved" && !l.accepted_at && !l.ended_at))
                ),
                error: null,
              };
            }
            const found = state.lines.find((l) =>
              "request_id" in filters ? l.request_id === filters.request_id : l.status === filters.status && l.livemode === filters.livemode
            );
            return { data: found ?? null, error: null };
          }
        }
        throw new Error(`unexpected table ${table}`);
      };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "is", "in", "limit", "order"]) chain[m] = () => chain;
      chain.eq =(column: string, value: unknown) => {
        filters[column] = value;
        return chain;
      };
      chain.or = (expr: string) => {
        filters.or = expr;
        return chain;
      };
      chain.insert = (row: Line) => {
        insert = row;
        return chain;
      };
      chain.delete = () => {
        deleting = true;
        return chain;
      };
      chain.update = (row: { charges_enabled: boolean; livemode: boolean }) => {
        patch = row;
        return chain;
      };
      chain.maybeSingle = () => Promise.resolve(answer());
      chain.single = chain.maybeSingle;
      // `await admin.from(t).update(p).eq(...)`: the chain itself is awaited.
      chain.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(answer).then(ok, no);
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, state };
}

const ASK = { request_id: REQ, usd_cents: 100_000, terms_version: CREDIT_TERMS_VERSION as string | null };
const HEADERS = new Headers({ "cf-connecting-ip": "203.0.113.7", "user-agent": "probe/1.0" });
const send = (client: SupabaseClient, isOwner = true, ask: typeof ASK = ASK) =>
  sendCreditLineRequest(client, { placeId: PLACE, user: USER, isOwner, headers: HEADERS }, ask, { env: TEST_MODE });

Deno.test("request door: with the terms accepted the request is stored, Stripe or not, with where it came from", async () => {
  const { client, state } = fake({ account: null, accountError: true, contract: SIGNED });
  const res = await send(client);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.replay, body.line.state, body.line.usd_cents], [200, true, false, "pending", 100_000]);
  assertEquals(state.inserts.length, 1);
  assertEquals([state.inserts[0].request_id, state.inserts[0].livemode, state.inserts[0].local_cents, state.inserts[0].signed_by], [
    REQ, false, 100_000, USER.id,
  ]);
  assertEquals([state.inserts[0].request_ip, state.inserts[0].request_user_agent, state.inserts[0].raises_from_usd_cents], ["203.0.113.7", "probe/1.0", 0]);
  // MESITA-5849: stored at the version the request named.
  assertEquals(state.inserts[0].terms_version, CREDIT_TERMS_VERSION);
});

// MESITA-5849, legal path: a line never names a text the owner was not shown.
Deno.test("request door: a request that names older terms, or none, answers 409 terms_changed with the current version and writes no line", async () => {
  for (const terms_version of ["credit-2026-12", null]) {
    // Everything else is in order: only the terms stop it.
    const { client, state } = fake({ account: CHARGING, contract: SIGNED });
    const res = await send(client, true, { ...ASK, terms_version });
    const body = await res.json();
    assertEquals([res.status, body.ok, body.code, body.retryable, body.terms_version], [409, false, "terms_changed", true, CREDIT_TERMS_VERSION]);
    assertEquals([state.inserts.length, state.lines.length], [0, 0]);
  }
});

Deno.test("request door: a replay of a line stored at older terms answers that line", async () => {
  const stored = storedLine();
  stored.terms_version = "credit-2026-12";
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, lines: [stored] });
  const res = await send(client, true, { ...ASK, terms_version: "credit-2026-12" });
  const body = await res.json();
  assertEquals([res.status, body.ok, body.replay, body.line.id, body.line.terms_version], [200, true, true, stored.id, "credit-2026-12"]);
  assertEquals(state.inserts.length, 0);
});

Deno.test("request door: no current signature answers needs_contract and writes no line", async () => {
  const outdated = { signed_at: "2026-11-01T00:00:00Z", terms_version: "package-2026-10" };
  for (const contract of [null, outdated]) {
    const { client, state } = fake({ account: CHARGING, contract });
    const res = await send(client);
    const body = await res.json();
    assertEquals([res.status, body.ok, body.code], [409, false, "needs_contract"]);
    assertEquals([state.inserts.length, state.lines.length], [0, 0]);
  }
});

// MESITA-5709: publishing a newer Commerce account terms version is an insert; the
// door reads it at once and a place signed at the old one is refused.
Deno.test("request door: a newer stored terms version answers needs_contract, no deploy", async () => {
  const signedOk = fake({ account: CHARGING, contract: SIGNED });
  assertEquals((await send(signedOk.client)).status, 200, "signed at the current version: the request goes through");
  const terms = await storedTerms("package-2027-01", "Mesita credits agreement (version package-2027-01).");
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, terms });
  const res = await send(client);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.code], [409, false, "needs_contract"]);
  assertEquals([state.inserts.length, state.lines.length], [0, 0]);
});

Deno.test("request door: an onboarding step that cannot be read is a 500 and writes no line", async () => {
  for (const world of [{ account: CHARGING, contractError: true }]) {
    const { client, state } = fake(world);
    const res = await send(client);
    const body = await res.json();
    assertEquals([res.status, body.ok, body.code], [500, false, undefined]);
    assertEquals(state.inserts.length, 0);
  }
});

/** This request, as the place already stored it. */
function storedLine(): Line {
  const line: Line = {
    id: "22222222-2222-4222-8222-222222222222",
    place_id: PLACE,
    livemode: false,
    request_id: REQ,
    usd_cents: 100_000,
    currency: "USD",
    fx_rate: "1.00000000",
    fx_date: "2026-12-04",
    fx_source: "identity",
    local_cents: 100_000,
    fee_min_bps: 200,
    fee_max_bps: 1000,
    fee_bps: 500,
    terms_version: CREDIT_TERMS_VERSION,
    status: "pending",
    signed_by_email: "owner@example.com",
    signed_at: "2026-12-04T12:00:00Z",
    decided_at: null,
    decision_note: null,
    ended_at: null,
    end_note: null,
  };
  return line;
}

Deno.test("request door: a replayed request_id answers the stored request before the onboarding read", async () => {
  const stored = storedLine();
  // Both onboarding reads would fail, and the place no longer passes either
  // step: the stored request still answers.
  const { client, state } = fake({ accountError: true, contractError: true, lines: [stored] });
  const res = await send(client);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.replay, body.line.id], [200, true, true, stored.id]);
  assertEquals([state.onboardingReads, state.inserts.length], [0, 0]);

  // The same id for another amount is still the conflict, not a second line.
  const other = await send(client, true, { ...ASK, usd_cents: 1_000_000 });
  assertEquals([other.status, (await other.json()).code, state.inserts.length], [409, "request_id_conflict", 0]);
});

// One call, not two: the fake stores the other send's line between this
// call's lookup and its insert, and refuses the insert as the unique index
// would. What is pinned is the door's wiring of that refusal. Two real
// transactions on one request_id are the database's
// (the table's unique key on place and request_id).
Deno.test("request door: an insert refused because the request_id is already stored answers the stored line as a replay", async () => {
  const winner = storedLine();
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, racer: winner });
  const res = await send(client);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.replay, body.line.id], [200, true, true, winner.id]);
  assertEquals([state.inserts.length, state.lines.length], [0, 1]);
});

// The concurrent case at the door: two calls of one request run interleaved
// over one store whose insert keeps request_id unique, as the table's key
// does. Both read no stored line, both reach the insert, one is refused.
// The calls overlap in this process; they are not two database transactions.
Deno.test("request door: two overlapping sends of one request store one line, and the other answers it as a replay or a conflict", async () => {
  const same = fake({ account: CHARGING, contract: SIGNED });
  const both = await Promise.all([send(same.client), send(same.client)]);
  const bodies = await Promise.all(both.map((r) => r.json()));
  assertEquals(both.map((r) => r.status), [200, 200]);
  assertEquals(bodies.map((b) => b.replay).sort(), [false, true], "one stored it, the other replays it");
  assertEquals(bodies[0].line.id, bodies[1].line.id);
  assertEquals([same.state.inserts.length, same.state.refused, same.state.lines.length], [1, 1, 1], "both reached the insert; the key let one in");

  // The same id for another amount, overlapping: one line, and the loser is told.
  const differ = fake({ account: CHARGING, contract: SIGNED });
  const other = { ...ASK, usd_cents: 1_000_000 };
  const pair = await Promise.all([send(differ.client), send(differ.client, true, other)]);
  const codes = (await Promise.all(pair.map((r) => r.json()))).map((b) => (b.ok ? "stored" : b.code)).sort();
  assertEquals(codes, ["request_id_conflict", "stored"]);
  assertEquals([differ.state.inserts.length, differ.state.refused, differ.state.lines.length], [1, 1, 1]);

  // MESITA-5849: one tab at today's terms and one opened before a bump,
  // overlapping: the current one stores its line, the stale one is told.
  const terms = fake({ account: CHARGING, contract: SIGNED });
  const stale = { ...ASK, request_id: "66666666-6666-4666-8666-666666666666", terms_version: "credit-2026-12" };
  const mixed = await Promise.all([send(terms.client), send(terms.client, true, stale)]);
  const outcomes = (await Promise.all(mixed.map((r) => r.json()))).map((b) => (b.ok ? b.line.terms_version : b.code));
  assertEquals(outcomes, [CREDIT_TERMS_VERSION, "terms_changed"]);
  assertEquals(terms.state.inserts.map((l) => l.terms_version), [CREDIT_TERMS_VERSION]);
});

// MESITA-5766, money path: a place sends at most the month's number of
// requests. The count is limit_take's (pinned in tests/database/app_limits.test.sql);
// this pins the door: the key and the subject, the refusal, nothing stored.
Deno.test("request door: with the limit at 1, a second request in the month is request_limit, 429, and writes no line", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limit: 1 });
  const first = await send(client);
  assertEquals(first.status, 200);
  assertEquals(state.limitCalls, [{ p_key: "credit_requests_per_place_month", p_subject: PLACE }]);
  // Mesita rejected the first; the place asks again with a new request.
  state.lines[0].status = "rejected";
  const again = await send(client, true, { ...ASK, request_id: "77777777-7777-4777-8777-777777777777" });
  const body = await again.json();
  assertEquals([again.status, body.ok, body.code, body.retryable, body.retry_at], [429, false, "request_limit", false, "2027-01-03T12:00:00Z"]);
  assertEquals([state.inserts.length, state.lines.length, state.takes, state.hits], [1, 1, 1, 1]);
});

Deno.test("request door: a retry that answers the stored request takes no slot", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limit: 1 });
  assertEquals((await send(client)).status, 200);
  for (let i = 0; i < 3; i++) {
    const res = await send(client);
    const body = await res.json();
    assertEquals([res.status, body.replay], [200, true]);
  }
  assertEquals([state.limitCalls.length, state.takes, state.hits, state.inserts.length], [1, 1, 0, 1]);
});

Deno.test("request door: a request refused by an earlier guard takes no slot", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limit: 1 });
  const res = await send(client, true, { ...ASK, terms_version: null });
  assertEquals((await res.json()).code, "terms_changed");
  assertEquals(state.limitCalls.length, 0);
});

// A throw is serveJson's 500, as a failed place_credit_lines read is.
Deno.test("request door: a limit that cannot be asked throws (a 500) and writes no line", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limitError: true });
  await assertRejects(() => send(client), Error, "credit request limit: limit_take: boom");
  assertEquals(state.inserts.length, 0);
});

// The concurrent case: requests with different ids overlap over one count.
// The pending index lets one line wait at a time; here none waits, so only
// the count stops them. With the limit at 2, two of three are stored.
Deno.test("request door: overlapping new requests past the limit store only what the limit allows", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limit: 2 });
  const ids = ["81111111-1111-4111-8111-111111111111", "82222222-2222-4222-8222-222222222222", "83333333-3333-4333-8333-333333333333"];
  const res = await Promise.all(ids.map((request_id) => send(client, true, { ...ASK, request_id })));
  const codes = (await Promise.all(res.map((r) => r.json()))).map((b) => (b.ok ? "stored" : b.code)).sort();
  assertEquals(codes, ["request_limit", "stored", "stored"]);
  assertEquals([state.takes, state.hits, state.inserts.length], [2, 1, 2]);
});

// MESITA-5895, money path: a slot is spent only by a stored line. Each way
// the insert after the take stores nothing gives the slot back.
Deno.test("request door: overlapping sends of one request store one line and spend one slot", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limit: 3 });
  const pair = await Promise.all([send(client), send(client)]);
  const bodies = await Promise.all(pair.map((r) => r.json()));
  assertEquals(bodies.map((b) => [b.ok, b.replay]).sort(), [[true, false], [true, true]]);
  // Both passed the lookup before either wrote, so both took a slot; the
  // loser of the request_id index gave its slot back.
  assertEquals([state.inserts.length, state.limitCalls.length, state.takes, state.givenBack], [1, 2, 1, 1]);
});

Deno.test("request door: an insert the one-pending index refuses is pending_exists and spends no slot", async () => {
  const racer = { id: "99999999-9999-4999-8999-999999999999", request_id: "98888888-8888-4888-8888-888888888888", status: "pending", livemode: false, usd_cents: 100_000 };
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limit: 1, pendingRacer: racer });
  const res = await send(client);
  const body = await res.json();
  assertEquals([body.ok, body.code], [false, "pending_exists"]);
  assertEquals([state.inserts.length, state.limitCalls.length, state.takes, state.givenBack], [0, 1, 0, 1]);
});

Deno.test("request door: a failed insert throws (a 500) and spends no slot", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, limit: 1, insertError: true });
  await assertRejects(() => send(client), Error, "place_credit_lines");
  assertEquals([state.inserts.length, state.limitCalls.length, state.takes, state.givenBack], [0, 1, 0, 1]);
});

Deno.test("request door: the limit refusal names the day a slot frees", async () => {
  const { client } = fake({ account: CHARGING, contract: SIGNED, limit: 0 });
  const body = await (await send(client)).json();
  assertEquals([body.code, body.error], ["request_limit", "Your place has reached its limit of balance limit requests. You can ask again on 3 January 2027."]);
});
