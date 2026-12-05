// The credit line request at its door (MESITA-5633): sendCreditLineRequest
// over a fake database and Stripe, with the real onboarding reader and the
// real requestCreditLine between them. The pure guards are pinned in
// credit-line-request.test.ts; this pins the wiring: which onboarding step
// feeds which guard, and that a replay answers before the onboarding read.
// Money path: a wrong wire lets a place request a line with no signature.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { ReadEnv, StripeCall } from "../integrations/stripe/stripe.ts";
import { LOYALTY_CARDS_TERMS_VERSION } from "./payments.ts";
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
  lines?: Line[];
  /** Another call stores this line between this call's lookup and its insert. */
  racer?: Line;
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
    onboardingReads: 0,
  };
  const client = {
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      let insert: Line | null = null;
      let patch: { charges_enabled: boolean; livemode: boolean } | null = null;
      const answer = (): { data: unknown; error: { message: string } | null } => {
        switch (table) {
          case "places":
            return { data: { id: PLACE, currency: "USD" }, error: null };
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
          case "place_credit_lines": {
            if (insert && world.racer && !state.lines.includes(world.racer)) {
              state.lines.push(world.racer);
              const error = { code: "23505", message: 'duplicate key value violates unique constraint "place_credit_lines_request_id_key"' };
              return { data: null, error };
            }
            if (insert) {
              const line = { id: "44444444-4444-4444-8444-444444444444", signed_at: "2026-12-04T12:00:00Z", ...insert };
              state.inserts.push(line);
              state.lines.push(line);
              return { data: line, error: null };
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
      for (const m of ["select", "is", "in", "limit"]) chain[m] = () => chain;
      chain.eq =(column: string, value: unknown) => {
        filters[column] = value;
        return chain;
      };
      chain.insert = (row: Line) => {
        insert = row;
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

function stripe(charges: boolean) {
  const calls: string[] = [];
  const call = ((method: string, path: string) => {
    calls.push(`${method} ${path}`);
    return Promise.resolve({ country: "US", charges_enabled: charges, details_submitted: true, payouts_enabled: charges });
  }) as unknown as StripeCall;
  return { call, calls };
}

const ASK = { request_id: REQ, usd_cents: 100_000, fx_date: null };
const send = (client: SupabaseClient, call: StripeCall = stripe(false).call, isOwner = true) =>
  sendCreditLineRequest(client, { placeId: PLACE, user: USER, isOwner }, ASK, { env: TEST_MODE, stripe: call });

Deno.test("request door: with Stripe charging and a current signature the line is stored", async () => {
  const { client, state } = fake({ account: CHARGING, contract: SIGNED });
  const res = await send(client);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.replay, body.line.state, body.line.usd_cents], [200, true, false, "pending", 100_000]);
  assertEquals(state.inserts.length, 1);
  assertEquals([state.inserts[0].request_id, state.inserts[0].livemode, state.inserts[0].local_cents, state.inserts[0].signed_by], [
    REQ, false, 100_000, USER.id,
  ]);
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

Deno.test("request door: Stripe comes first, asked before a refusal", async () => {
  // No account: refused on Stripe even with a signature, nothing to ask Stripe.
  const none = fake({ account: null, contract: SIGNED });
  const s0 = stripe(true);
  const no = await send(none.client, s0.call);
  assertEquals([no.status, (await no.json()).code, none.state.inserts.length, s0.calls.length], [409, "stripe_not_charging", 0, 0]);

  // The stored row is behind Stripe: asked, stored, and the request goes on
  // to the next step (here, the signature).
  const behind = fake({ account: { charges_enabled: false, livemode: false }, contract: null });
  const s1 = stripe(true);
  const next = await send(behind.client, s1.call);
  assertEquals([next.status, (await next.json()).code, s1.calls], [409, "needs_contract", ["GET accounts/acct_1"]]);
  assertEquals(behind.state.account, CHARGING);

  const signed = fake({ account: { charges_enabled: false, livemode: false }, contract: SIGNED });
  const yes = await send(signed.client, stripe(true).call);
  assertEquals([yes.status, signed.state.inserts.length], [200, 1]);
});

Deno.test("request door: an onboarding step that cannot be read is a 500 and writes no line", async () => {
  for (const world of [{ accountError: true, contract: SIGNED }, { account: CHARGING, contractError: true }]) {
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
    questionnaire: null,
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
  const other = await sendCreditLineRequest(client, { placeId: PLACE, user: USER, isOwner: true }, { ...ASK, usd_cents: 1_000_000 }, { env: TEST_MODE, stripe: null });
  assertEquals([other.status, (await other.json()).code, state.inserts.length], [409, "request_id_conflict", 0]);
});

// The concurrent case: both sends pass the lookup, the unique index lets one
// insert through, and the loser reads the winner's line again.
Deno.test("request door: two sends of one request at once store one line, the loser answers it as a replay", async () => {
  const winner = storedLine();
  const { client, state } = fake({ account: CHARGING, contract: SIGNED, racer: winner });
  const res = await send(client);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.replay, body.line.id], [200, true, true, winner.id]);
  assertEquals([state.inserts.length, state.lines.length], [0, 1]);
});
