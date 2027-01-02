// An approved balance limit goes live (MESITA-7407). Money path: a wrong guard
// opens sales before Stripe or the terms, and a wrong amount gives a place more
// prepaid balance than Mesita approved.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ReadEnv } from "../integrations/stripe/stripe.ts";
import type { FxError, FxRate } from "./fx.ts";
import { putApprovedLimitLive } from "./credit-line-go-live.ts";
import { LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";
import { SEEDED } from "./credit-account-terms.fixtures.ts";

const PLACE = "33333333-3333-4333-8333-333333333333";
const LINE = "22222222-2222-4222-8222-222222222222";
const OWNER = "55555555-5555-4555-8555-555555555555";
const ENV: ReadEnv = (name) => ({ PAYMENTS_STRIPE_MODE: "test" } as Record<string, string>)[name];
const RATE: FxRate = { ok: true, quote: "MXN", rate: "18.50000000", rate_date: "2026-12-18", source: "ecb" };

const ROW = {
  id: LINE, place_id: PLACE, livemode: false, usd_cents: 1_000_000, raises_from_usd_cents: 100_000, currency: "mxn", fx_source: "ecb",
  local_cents: 1, status: "approved", terms_version: "balance-2026-12", signed_by: OWNER, signed_by_email: "owner@example.com",
  request_ip: "203.0.113.7", request_user_agent: "probe/1.0",
};

function fake(w: { line?: Record<string, unknown> | null; charging?: boolean; signed?: boolean; currency?: string; answer?: Record<string, unknown> }) {
  const writes: Record<string, unknown>[] = [];
  const switches: Record<string, unknown>[] = [];
  const filters: string[] = [];
  const client = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      if (fn !== "place_credit_line_accept") throw new Error(`unexpected rpc ${fn}`);
      writes.push(args);
      return Promise.resolve({ data: w.answer ?? { ok: true, replay: false }, error: null });
    },
    from: (table: string) => {
      const data = () => {
        switch (table) {
          case "place_credit_lines": return w.line === null ? [] : [{ ...ROW, ...w.line }];
          case "places": return { id: PLACE, currency: w.currency ?? "MXN" };
          case "credit_account_terms": return SEEDED;
          case "loyalty_cards_contracts": return w.signed === false ? null : { signed_at: "2026-12-18T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION };
          // No account at all: nothing to ask Stripe about.
          case "place_payment_accounts": return w.charging === false ? null : { place_id: PLACE, charges_enabled: true, livemode: false };
          case "place_settings": return [{ place_id: PLACE }];
        }
        throw new Error(`unexpected table ${table}`);
      };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "in", "limit", "order"]) chain[m] = () => chain;
      chain.update = (p: Record<string, unknown>) => (switches.push(p), chain);
      chain.eq = (c: string, v: unknown) => (table === "place_credit_lines" && filters.push(`${c}=${v}`), chain);
      chain.is = (c: string, v: unknown) => (table === "place_credit_lines" && filters.push(`${c}=${v}`), chain);
      chain.maybeSingle = () => Promise.resolve({ data: data(), error: null });
      chain.single = chain.maybeSingle;
      chain.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve({ data: data(), error: null }).then(ok, no);
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, writes, switches, filters };
}

const go = (client: SupabaseClient, fx: FxRate | FxError = RATE) => putApprovedLimitLive(client, PLACE, { env: ENV, rate: () => Promise.resolve(fx) });

Deno.test("live: the increase alone, at the day's rate, accepted by the owner who asked", async () => {
  const { client, writes, switches, filters } = fake({});
  assertEquals(await go(client), true);
  // MESITA-7661: Pay Bill is always on from the moment a limit is live.
  // A raise (ROW builds on a live US$1,000) writes no voucher switch (MESITA-7697).
  assertEquals(switches.map((s) => [s.cash_payments, "pay_cards" in s, s.updated_by]), [[true, false, OWNER]]);
  assertEquals(switches.some((s) => "voucher_200" in s || "voucher_5000" in s), false);
  const w = writes[0];
  assertEquals([w.p_line_id, w.p_place_id, w.p_livemode, w.p_fx_rate, w.p_fx_date, w.p_fx_source, w.p_local_cents], [
    LINE, PLACE, false, "18.50000000", "2026-12-18", "ecb", 16_650_000,
  ]);
  assertEquals([w.p_by, w.p_by_email, w.p_ip, w.p_user_agent, w.p_terms_version], [OWNER, "owner@example.com", "203.0.113.7", "probe/1.0", "balance-2026-12"]);
  assertEquals(filters, [`place_id=${PLACE}`, "commerce_accounts.status=open", "livemode=false", "status=approved", "accepted_at=null", "ended_at=null"]);
});

Deno.test("live: nothing is written while anything it waits for is missing", async () => {
  const none: [string, Parameters<typeof fake>[0], (FxRate | FxError)?][] = [
    ["nothing approved", { line: null }],
    ["no Stripe", { charging: false }],
    ["the terms are not accepted", { signed: false }],
    ["the place changed its currency", { currency: "USD" }],
    ["nobody on record asked", { line: { signed_by: null } }],
    ["no rate today", {}, { ok: false, code: "fx_unavailable", status: 503, error: "x" }],
  ];
  for (const [why, world, fx] of none) {
    const { client, writes, switches } = fake(world);
    assertEquals([await go(client, fx), writes.length, switches.length], [false, 0, 0], why);
  }
});

Deno.test("live: a second call, or the database's refusal, is not a new limit", async () => {
  for (const answer of [{ ok: true, replay: true }, { ok: false, code: "stripe_not_charging" }]) {
    assertEquals(await go(fake({ answer }).client), false);
  }
});

// MESITA-7697 (Pato, 2026-12-22): setup ends with Small on and Big off.
// MESITA-8092: Medium starts where Small is, so setup turns it on too. A wrong
// write here puts a MX$2,000 voucher on sale the owner never chose, or flips a
// switch the owner already set.
Deno.test("live: the first limit stores Small and Medium on and never writes Big", async () => {
  const first = fake({ line: { raises_from_usd_cents: 0 } });
  assertEquals(await go(first.client), true);
  const vouchers = first.switches.filter((s) => "voucher_200" in s);
  assertEquals(vouchers.map((s) => [s.voucher_200, s.voucher_1000, s.prepayments, s.stripe_payments, s.updated_by]), [[true, true, true, true, OWNER]]);
  assertEquals(first.switches.some((s) => "voucher_5000" in s), false, "Big stays at its column default, off");
  // Pay Bill is still its own write, so a refused voucher never takes it down.
  assertEquals(first.switches.filter((s) => "cash_payments" in s).length, 1);

  // A second call for the same first limit is a replay: the owner may have
  // turned Small off since, so nothing is written for the vouchers.
  const replay = fake({ line: { raises_from_usd_cents: 0 }, answer: { ok: true, replay: true } });
  assertEquals(await go(replay.client), false);
  assertEquals(replay.switches.some((s) => "voucher_200" in s || "voucher_1000" in s || "voucher_5000" in s), false);
});
