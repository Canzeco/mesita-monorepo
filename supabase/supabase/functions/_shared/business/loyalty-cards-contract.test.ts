// Signing the Credit Account (MESITA-5577, Genesis A1): Stripe comes first.
// A new signature is refused until the place's Stripe account charges; a
// signature already stored is never read against Stripe. MESITA-5633: the
// Stripe step is asked fresh, so a place that finished Stripe onboarding
// since the last page load signs at once. Money gate, so pinned at the door:
// the fake is the database and Stripe, the onboarding reader is the real one.
// MESITA-5709: the version and sha256 stored are the newest stored text's.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { ReadEnv, StripeCall } from "../integrations/stripe/stripe.ts";
import { contractViewOf, type CreditAccountTerms, LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";
import { signerIp, signLoyaltyCardsContract } from "./loyalty-cards-contract.ts";
import { SEEDED, storedTerms, termsRead } from "./credit-account-terms.fixtures.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const USER = { id: "55555555-5555-4555-8555-555555555555", email: "owner@example.com" } as unknown as AuthedUser;
const TEST_MODE: ReadEnv = (name) => ({ PAYMENTS_STRIPE_MODE: "test" } as Record<string, string>)[name];

type Contract = { signed_at: string; terms_version: string; owner_current?: boolean; signed_by_email?: string } | null;
type Account = { charges_enabled: boolean; livemode: boolean } | null;

/** A fake over the tables signing touches. `contract` is the live row; an
 *  insert or a re-sign stores the new one, so the reply's re-read sees it.
 *  `account` is the stored Stripe snapshot; a refresh writes over it. */
function fake(start: Contract, account: Account = null, accountError: { message: string } | null = null) {
  const state = {
    contract: start,
    account,
    accountReads: 0,
    inserts: [] as Record<string, unknown>[],
    resigns: 0,
    resignArgs: [] as Record<string, unknown>[],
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
      if (table === "place_payment_accounts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => {
                state.accountReads++;
                const row = state.account ? { place_id: PLACE, stripe_account_id: "acct_1", ...state.account } : null;
                return Promise.resolve({ data: accountError ? null : row, error: accountError });
              },
            }),
          }),
          update: (patch: { charges_enabled: boolean; livemode: boolean }) => ({
            eq: () => ({
              eq: () => {
                state.account = { charges_enabled: patch.charges_enabled, livemode: patch.livemode };
                return Promise.resolve({ error: null });
              },
            }),
          }),
        };
      }
      // readVoucherPlace: whatever the chain, the place row answers MXN.
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "limit"]) chain[m] = () => chain;
      chain.maybeSingle = () => Promise.resolve({ data: { id: PLACE, currency: "MXN" }, error: null });
      chain.single = chain.maybeSingle;
      return chain;
    },
    rpc: (name: string, args: { p_terms_version: string }) => {
      if (name !== "loyalty_cards_contract_resign") throw new Error(`unexpected rpc ${name}`);
      state.resigns++;
      state.resignArgs.push(args);
      sign(args.p_terms_version);
      return Promise.resolve({ error: null });
    },
  } as unknown as SupabaseClient;
  return { client, state };
}

/** Stripe's answer for the account: charging or not, or unreachable. */
function stripe(answer: boolean | "down") {
  const calls: string[] = [];
  const call = ((method: string, path: string) => {
    calls.push(`${method} ${path}`);
    return answer === "down"
      ? Promise.reject(new Error("stripe down"))
      : Promise.resolve({ country: "MX", charges_enabled: answer, details_submitted: true, payouts_enabled: answer });
  }) as unknown as StripeCall;
  return { call, calls };
}

const sign = (client: SupabaseClient, call: StripeCall) =>
  signLoyaltyCardsContract(client, { placeId: PLACE, user: USER, role: "owner", headers: new Headers() }, { env: TEST_MODE, stripe: call });

const ONBOARDING = { charges_enabled: false, livemode: false };
const CHARGING = { charges_enabled: true, livemode: false };

Deno.test("sign: no Stripe account in this mode is refused with needs_stripe, nothing stored", async () => {
  for (const account of [null, { charges_enabled: true, livemode: true }]) {
    const { client, state } = fake(null, account);
    const s = stripe(true);
    const res = await sign(client, s.call);
    const body = await res.json();
    assertEquals([res.status, body.ok, body.code], [409, false, "needs_stripe"]);
    assertEquals(typeof body.error, "string", "a sentence the page can show");
    assertEquals([state.inserts.length, state.resigns, state.contract, s.calls.length], [0, 0, null, 0]);
  }
});

Deno.test("sign: with Stripe charging in the stored row it signs as before, Stripe not asked", async () => {
  const { client, state } = fake(null, CHARGING);
  const s = stripe("down");
  const res = await sign(client, s.call);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.outcome, body.contract.signed], [200, true, "signed", true]);
  assertEquals([state.inserts.length, s.calls.length], [1, 0]);
  assertEquals([state.inserts[0].place_id, state.inserts[0].terms_version, state.inserts[0].currency, state.inserts[0].signer_role], [
    PLACE, LOYALTY_CARDS_TERMS_VERSION, "mxn", "owner",
  ]);
});

// MESITA-5633: the stored row still says "onboarding" (no page load since the
// owner finished Stripe), Stripe says the account charges.
Deno.test("sign: an account that began charging since the last page load signs at once", async () => {
  const { client, state } = fake(null, ONBOARDING);
  const s = stripe(true);
  const res = await sign(client, s.call);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.outcome, body.code], [200, true, "signed", undefined]);
  assertEquals(s.calls, ["GET accounts/acct_1"]);
  assertEquals(state.account, CHARGING, "what Stripe said is stored");
  assertEquals(state.inserts.length, 1);
});

Deno.test("sign: an account Stripe says does not charge yet is still refused", async () => {
  const { client, state } = fake(null, ONBOARDING);
  const s = stripe(false);
  const res = await sign(client, s.call);
  assertEquals([res.status, (await res.json()).code], [409, "needs_stripe"]);
  assertEquals([s.calls.length, state.inserts.length, state.contract], [1, 0, null]);
});

Deno.test("sign: a signature already stored stays valid without Stripe, and Stripe is never read", async () => {
  const { client, state } = fake({ signed_at: "2026-11-20T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION }, ONBOARDING);
  const s = stripe(false);
  const res = await sign(client, s.call);
  const body = await res.json();
  assertEquals([res.status, body.outcome, body.contract.signed], [200, "already_signed", true]);
  assertEquals([state.accountReads, s.calls.length, state.inserts.length, state.resigns], [0, 0, 0, 0]);
});

Deno.test("sign: re-signing an outdated agreement is a new signature, so it needs Stripe too", async () => {
  const old = { signed_at: "2026-11-01T00:00:00Z", terms_version: "package-2026-10" };
  const refused = fake(old, ONBOARDING);
  const no = await sign(refused.client, stripe(false).call);
  assertEquals([no.status, (await no.json()).code], [409, "needs_stripe"]);
  assertEquals([refused.state.resigns, refused.state.contract], [0, old], "the old row is left as it was");

  const allowed = fake(old, CHARGING);
  const yes = await sign(allowed.client, stripe(true).call);
  assertEquals([yes.status, (await yes.json()).outcome, allowed.state.resigns], [200, "resigned", 1]);
});

// MESITA-7108: a signature is its owner's.
Deno.test("sign: a new owner signs again at the same version, and never reads the former owner's signature", async () => {
  const former = { signed_at: "2026-11-20T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION, owner_current: false, signed_by_email: "former@example.com" };
  const view = contractViewOf(former, LOYALTY_CARDS_TERMS_VERSION);
  assertEquals([view.signed, view.new_owner, view.signed_at, view.signed_by_email], [false, true, null, null]);
  const { client, state } = fake(former, CHARGING);
  const res = await sign(client, stripe(true).call);
  assertEquals([res.status, (await res.json()).outcome, state.resigns, state.inserts.length], [200, "resigned", 1, 0]);
});

Deno.test("sign: a Stripe state that cannot be read is a 500, never a signature and never a false refusal", async () => {
  // The account row cannot be read; Stripe cannot be reached; no key to ask with.
  const cases: [ReturnType<typeof fake>, StripeCall | null][] = [
    [fake(null, CHARGING, { message: "boom" }), stripe(true).call],
    [fake(null, ONBOARDING), stripe("down").call],
    [fake(null, ONBOARDING), null],
  ];
  for (const [{ client, state }, call] of cases) {
    const res = await signLoyaltyCardsContract(client, { placeId: PLACE, user: USER, role: "owner", headers: new Headers() }, { env: TEST_MODE, stripe: call });
    const body = await res.json();
    assertEquals([res.status, body.ok, body.code], [500, false, undefined]);
    assertEquals(state.inserts.length, 0);
  }
});

// ━━━ MESITA-5709: the text signed is the stored current version ━━━━━━━━━━━━

Deno.test("sign: the version and sha256 stored are the stored current row's", async () => {
  const { client, state } = fake(null, CHARGING);
  const res = await sign(client, stripe(true).call);
  const body = await res.json();
  assertEquals([res.status, body.outcome, body.contract.signed, body.contract.current_version], [200, "signed", true, SEEDED.version]);
  assertEquals([state.inserts[0].terms_version, state.inserts[0].text_sha256], [SEEDED.version, SEEDED.sha256]);
});

Deno.test("sign: a newer stored version makes a signed place outdated; signing again stores the new text, no deploy", async () => {
  const { client, state } = fake({ signed_at: "2026-12-01T00:00:00Z", terms_version: SEEDED.version }, CHARGING);
  state.terms = await storedTerms("package-2027-01", "Mesita credits agreement (version package-2027-01).\n\n1. The lawyer's text.");
  const res = await sign(client, stripe(true).call);
  const body = await res.json();
  assertEquals([res.status, body.outcome, body.contract.signed, body.contract.terms_version], [200, "resigned", true, "package-2027-01"]);
  assertEquals([state.resignArgs[0].p_terms_version, state.resignArgs[0].p_text_sha256], ["package-2027-01", state.terms.sha256]);
});

Deno.test("sign: a version published while a signature is in flight leaves it at the version it read", async () => {
  const { client, state } = fake(null, CHARGING);
  const next = await storedTerms("package-2027-01", "Mesita credits agreement (version package-2027-01).");
  // Publish right after the door read the terms (the Stripe step runs next).
  const s = stripe(true);
  const call = ((m: Parameters<StripeCall>[0], p: string) => {
    state.terms = next;
    return s.call(m, p);
  }) as unknown as StripeCall;
  state.account = { charges_enabled: false, livemode: false };
  const body = await (await sign(client, call)).json();
  assertEquals([body.outcome, state.inserts[0].terms_version, state.inserts[0].text_sha256], ["signed", SEEDED.version, SEEDED.sha256]);
  assertEquals([body.contract.signed, body.contract.current_version], [true, SEEDED.version], "the reply reads against the row it signed");
  // The next read sees the new version: the place is asked to sign it.
  const again = await (await sign(client, stripe(true).call)).json();
  assertEquals([again.outcome, again.contract.terms_version], ["resigned", "package-2027-01"]);
});

Deno.test("sign: a stored text that does not match its sha256 signs nothing", async () => {
  const { client, state } = fake(null, CHARGING);
  state.terms = { ...SEEDED, text: SEEDED.text + " " };
  const res = await sign(client, stripe(true).call);
  assertEquals([res.status, (await res.json()).ok, state.inserts.length, state.resigns], [500, false, 0, 0]);
});

Deno.test("sign: no stored version throws before anything is written", async () => {
  const { client, state } = fake(null, CHARGING);
  state.terms = null as unknown as CreditAccountTerms;
  let threw = false;
  await sign(client, stripe(true).call).catch(() => (threw = true));
  assertEquals([threw, state.inserts.length], [true, 0]);
});

Deno.test("the signer's address is the platform's, never the client's first X-Forwarded-For entry", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  assertEquals(signerIp(h({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "6.6.6.6, 203.0.113.7" })), "203.0.113.7");
  assertEquals(signerIp(h({ "x-real-ip": "203.0.113.8", "x-forwarded-for": "6.6.6.6" })), "203.0.113.8");
  assertEquals(signerIp(h({ "x-forwarded-for": "6.6.6.6, 198.51.100.2" })), "198.51.100.2");
  assertEquals(signerIp(h({})), null);
});
