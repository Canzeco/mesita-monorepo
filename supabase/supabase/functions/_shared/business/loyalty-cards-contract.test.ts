// Signing the Commerce agreement. MESITA-7260: the signature comes before Stripe,
// so the door never reads it; the US$10,000 line opens once Stripe charges,
// accepted by whoever signed. Money and legal gate, so pinned at the door.
// MESITA-5709: the version and sha256 stored are the newest stored text's.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { ReadEnv } from "../integrations/stripe/stripe.ts";
import type { FxRate, FxError } from "./fx.ts";
import { contractViewOf, type CreditAccountTerms, LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";
import { openWaitingLine, signerIp, signLoyaltyCardsContract } from "./loyalty-cards-contract.ts";
import { SEEDED, storedTerms, termsRead } from "./credit-account-terms.fixtures.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const USER = { id: "55555555-5555-4555-8555-555555555555", email: "owner@example.com" } as unknown as AuthedUser;
const TEST_MODE: ReadEnv = (name) => ({ PAYMENTS_STRIPE_MODE: "test" } as Record<string, string>)[name];

type Contract = { signed_at: string; terms_version: string; owner_current?: boolean; signed_by?: string; signed_by_email?: string; ip?: string; user_agent?: string } | null;

/** A fake over the tables signing touches. `contract` is the live row; an
 *  insert or a re-sign stores the new one, so the reply's re-read sees it.
 *  `charging` is what the line's own guard says of Stripe; any other read of
 *  the Stripe account fails the test. */
function fake(start: Contract, charging = true) {
  const state = {
    contract: start,
    charging,
    inserts: [] as Record<string, unknown>[],
    resigns: 0,
    resignArgs: [] as Record<string, unknown>[],
    /** Every ask for the included line; `line` is the one on record. */
    includes: [] as Record<string, unknown>[],
    line: null as string | null,
    /** The RPC's own refusal, or "down". */
    includeFails: null as string | null,
    /** The newest row of credit_account_terms. */
    terms: SEEDED as CreditAccountTerms,
  };
  const sign = (version: string) => {
    state.contract = { signed_at: "2026-12-04T12:00:00Z", terms_version: version };
  };
  const client = {
    from: (table: string) => {
      if (table === "credit_account_terms") return termsRead(() => state.terms).chain;
      if (table === "loyalty_cards_contracts") {
        return {
          // MESITA-7123: the signature of the open Commerce account only.
          select: () => ({ eq: () => ({ eq: (col: string, status: string) => {
            if (col !== "commerce_accounts.status" || status !== "open") throw new Error("unexpected filter");
            return { is: () => ({ maybeSingle: () => Promise.resolve({ data: state.contract, error: null }) }) };
          } }) }),
          insert: (row: Record<string, unknown>) => {
            state.inserts.push(row);
            sign(String(row.terms_version));
            return Promise.resolve({ error: null });
          },
        };
      }
      if (table === "place_payment_accounts") throw new Error("signing never reads Stripe");
      // readVoucherPlace: whatever the chain, the place row answers MXN.
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "limit"]) chain[m] = () => chain;
      chain.maybeSingle = () => Promise.resolve({ data: { id: PLACE, currency: "MXN" }, error: null });
      chain.single = chain.maybeSingle;
      return chain;
    },
    rpc: (name: string, args: { p_terms_version: string } & Record<string, unknown>) => {
      if (name === "place_credit_line_include") {
        state.includes.push(args);
        if (state.includeFails === "down") return Promise.resolve({ data: null, error: { message: "down" } });
        if (state.includeFails) return Promise.resolve({ data: { ok: false, code: state.includeFails }, error: null });
        if (state.line) return Promise.resolve({ data: { ok: true, replay: true, line_id: state.line }, error: null });
        if (!state.charging) return Promise.resolve({ data: { ok: false, code: "stripe_not_charging" }, error: null });
        if (!args.p_fx_rate) return Promise.resolve({ data: { ok: false, code: "bad_request" }, error: null });
        state.line = "line-1";
        return Promise.resolve({ data: { ok: true, replay: false, line_id: state.line }, error: null });
      }
      if (name !== "loyalty_cards_contract_resign") throw new Error(`unexpected rpc ${name}`);
      state.resigns++;
      state.resignArgs.push(args);
      sign(args.p_terms_version);
      return Promise.resolve({ error: null });
    },
  } as unknown as SupabaseClient;
  return { client, state };
}

const RATE: FxRate = { ok: true, quote: "MXN", rate: "18.50000000", rate_date: "2026-12-16", source: "ecb" };
const NO_RATE: FxError = { ok: false, code: "fx_unavailable", status: 503, error: "No rate", retry_after_s: 300 };

const sign = (client: SupabaseClient, fx: FxRate | FxError = RATE) =>
  signLoyaltyCardsContract(client, { placeId: PLACE, user: USER, role: "owner", headers: new Headers() }, { env: TEST_MODE, rate: () => Promise.resolve(fx) });

Deno.test("sign: a place whose Stripe does not charge yet signs, and no line opens", async () => {
  const { client, state } = fake(null, false);
  const res = await sign(client, NO_RATE);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.outcome, body.contract.signed], [200, true, "signed", true]);
  assertEquals([state.inserts.length, state.line], [1, null]);
  assertEquals([state.inserts[0].place_id, state.inserts[0].terms_version, state.inserts[0].currency, state.inserts[0].signer_role], [
    PLACE, LOYALTY_CARDS_TERMS_VERSION, "mxn", "owner",
  ]);
  // Signing again changes nothing while Stripe is missing.
  const again = await sign(client);
  assertEquals([again.status, (await again.json()).outcome, state.inserts.length, state.line], [200, "already_signed", 1, null]);
});

Deno.test("the waiting line opens once Stripe charges, accepted by whoever signed, and only once", async () => {
  const signed = { signed_at: "2026-12-17T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION, signed_by: USER.id, signed_by_email: "owner@example.com", ip: "203.0.113.7", user_agent: "probe/1.0" };
  const { client, state } = fake(signed, false);
  const deps = { env: TEST_MODE, rate: () => Promise.resolve(RATE) };
  assertEquals([await openWaitingLine(client, PLACE, deps), state.line], [false, null], "no Stripe, no line");
  state.charging = true;
  assertEquals([await openWaitingLine(client, PLACE, deps), state.line], [true, "line-1"]);
  const ask = state.includes.at(-1)!;
  assertEquals([ask.p_by, ask.p_by_email, ask.p_ip, ask.p_user_agent, ask.p_fx_rate], [USER.id, "owner@example.com", "203.0.113.7", "probe/1.0", "18.50000000"]);
  assertEquals(await openWaitingLine(client, PLACE, deps), false, "the one on record is not a new one");
});

Deno.test("the waiting line of a place nobody signed never opens", async () => {
  const { client, state } = fake(null);
  assertEquals([await openWaitingLine(client, PLACE, { env: TEST_MODE, rate: () => Promise.resolve(RATE) }), state.includes.length], [false, 0]);
});

Deno.test("sign: re-signing an outdated agreement needs no Stripe either", async () => {
  const { client, state } = fake({ signed_at: "2026-11-01T00:00:00Z", terms_version: "package-2026-10" }, false);
  const res = await sign(client);
  assertEquals([res.status, (await res.json()).outcome, state.resigns], [200, "resigned", 1]);
});

// ━━━ MESITA-7239: the signature brings US$10,000 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Deno.test("sign: a signature brings the line at the day's rate, and signing again brings no second one", async () => {
  const { client, state } = fake(null);
  assertEquals((await (await sign(client)).json()).outcome, "signed");
  // Asked once with no rate, then with the day's.
  const ask = state.includes[1];
  assertEquals(
    [state.includes.length, ask.p_place_id, ask.p_livemode, ask.p_fx_rate, ask.p_fx_date, ask.p_fx_source, ask.p_by],
    [2, PLACE, false, "18.50000000", "2026-12-16", "ecb", USER.id],
  );
  // The line is there: the second click reads no rate.
  const again = await sign(client, NO_RATE);
  assertEquals([again.status, (await again.json()).outcome, state.includes.length], [200, "already_signed", 3]);
});

Deno.test("sign: a day with no rate still signs, and the line waits for the rate", async () => {
  const { client, state } = fake(null);
  const res = await sign(client, NO_RATE);
  assertEquals([res.status, (await res.json()).outcome, state.inserts.length, state.line], [200, "signed", 1, null]);
  const again = await sign(client, NO_RATE);
  const body = await again.json();
  assertEquals([again.status, body.ok, body.code, body.retry_after_s], [503, false, "fx_unavailable", 300], "asked again, it says why");
  assertEquals((await (await sign(client)).json()).outcome, "already_signed");
  assertEquals([state.inserts.length, state.line], [1, "line-1"]);
});

Deno.test("sign: a signature left without its line gets it on the next click", async () => {
  const { client, state } = fake(null);
  state.includeFails = "down";
  const first = await sign(client);
  assertEquals([first.status, (await first.json()).outcome, state.line], [200, "signed", null], "the signature stands");
  state.includeFails = null;
  const second = await sign(client);
  assertEquals([second.status, (await second.json()).outcome, state.line], [200, "already_signed", "line-1"]);
  assertEquals(state.inserts.length, 1);
});

Deno.test("sign: a text that asks for a guarantor is signed, and its line waits", async () => {
  const { client, state } = fake(null);
  state.includeFails = "needs_guarantor";
  const res = await sign(client);
  assertEquals([res.status, (await res.json()).outcome, state.inserts.length, state.line], [200, "signed", 1, null]);
});

// MESITA-7108: a signature is its owner's.
Deno.test("sign: a new owner signs again at the same version, and never reads the former owner's signature", async () => {
  const former = { signed_at: "2026-11-20T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION, owner_current: false, signed_by_email: "former@example.com" };
  const view = contractViewOf(former, LOYALTY_CARDS_TERMS_VERSION);
  assertEquals([view.signed, view.new_owner, view.signed_at, view.signed_by_email], [false, true, null, null]);
  const { client, state } = fake(former);
  const res = await sign(client);
  assertEquals([res.status, (await res.json()).outcome, state.resigns, state.inserts.length], [200, "resigned", 1, 0]);
});

// ━━━ MESITA-5709: the text signed is the stored current version ━━━━━━━━━━━━

Deno.test("sign: the version and sha256 stored are the stored current row's", async () => {
  const { client, state } = fake(null);
  const res = await sign(client);
  const body = await res.json();
  assertEquals([res.status, body.outcome, body.contract.signed, body.contract.current_version], [200, "signed", true, SEEDED.version]);
  assertEquals([state.inserts[0].terms_version, state.inserts[0].text_sha256], [SEEDED.version, SEEDED.sha256]);
});

Deno.test("sign: a newer stored version makes a signed place outdated; signing again stores the new text, no deploy", async () => {
  const { client, state } = fake({ signed_at: "2026-12-01T00:00:00Z", terms_version: SEEDED.version });
  state.terms = await storedTerms("package-2027-01", "Mesita credits agreement (version package-2027-01).\n\n1. The lawyer's text.");
  const res = await sign(client);
  const body = await res.json();
  assertEquals([res.status, body.outcome, body.contract.signed, body.contract.terms_version], [200, "resigned", true, "package-2027-01"]);
  assertEquals([state.resignArgs[0].p_terms_version, state.resignArgs[0].p_text_sha256], ["package-2027-01", state.terms.sha256]);
});

Deno.test("sign: a stored text that does not match its sha256 signs nothing", async () => {
  const { client, state } = fake(null);
  state.terms = { ...SEEDED, text: SEEDED.text + " " };
  const res = await sign(client);
  assertEquals([res.status, (await res.json()).ok, state.inserts.length, state.resigns], [500, false, 0, 0]);
});

Deno.test("sign: no stored version throws before anything is written", async () => {
  const { client, state } = fake(null);
  state.terms = null as unknown as CreditAccountTerms;
  let threw = false;
  await sign(client).catch(() => (threw = true));
  assertEquals([threw, state.inserts.length], [true, 0]);
});

Deno.test("the signer's address is the platform's, never the client's first X-Forwarded-For entry", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  assertEquals(signerIp(h({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "6.6.6.6, 203.0.113.7" })), "203.0.113.7");
  assertEquals(signerIp(h({ "x-real-ip": "203.0.113.8", "x-forwarded-for": "6.6.6.6" })), "203.0.113.8");
  assertEquals(signerIp(h({ "x-forwarded-for": "6.6.6.6, 198.51.100.2" })), "198.51.100.2");
  assertEquals(signerIp(h({})), null);
});
