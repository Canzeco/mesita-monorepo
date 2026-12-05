// Signing the Credit Account (MESITA-5577, Genesis A1): Stripe comes first.
// A new signature is refused until the place's Stripe account charges; a
// signature already stored is never read against Stripe. Money gate, so pinned.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { LOYALTY_CARDS_TERMS_VERSION } from "./payments.ts";
import type { OnboardingState } from "./onboarding-state.ts";
import { creditLineBlock } from "./payments-page.ts";
import { signLoyaltyCardsContract } from "./loyalty-cards-contract.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const USER = { id: "55555555-5555-4555-8555-555555555555", email: "owner@example.com" } as unknown as AuthedUser;

type Contract = { signed_at: string; terms_version: string } | null;

/** A fake over the tables signing touches. `contract` is the live row;
 *  an insert or a re-sign stores the new one, so the reply's re-read sees it. */
function fake(start: Contract) {
  const state = { contract: start, inserts: [] as Record<string, unknown>[], resigns: 0 };
  const sign = (version: string) => {
    state.contract = { signed_at: "2026-12-04T12:00:00Z", terms_version: version };
  };
  const client = {
    from: (table: string) => {
      if (table === "loyalty_cards_contracts") {
        return {
          select: () => ({ eq: () => ({ is: () => ({ maybeSingle: () => Promise.resolve({ data: state.contract, error: null }) }) }) }),
          insert: (row: Record<string, unknown>) => {
            state.inserts.push(row);
            sign(String(row.terms_version));
            return Promise.resolve({ error: null });
          },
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
      sign(args.p_terms_version);
      return Promise.resolve({ error: null });
    },
  } as unknown as SupabaseClient;
  return { client, state };
}

const onboarding = (stripe_ready: boolean | null) => {
  const calls = { n: 0 };
  const read = (): Promise<OnboardingState> => {
    calls.n++;
    return Promise.resolve({ stripe_ready, credit_account_signed: false, has_approved_line: false });
  };
  return { read, calls };
};

const sign = (client: SupabaseClient, read: () => Promise<OnboardingState>) =>
  signLoyaltyCardsContract(client, { placeId: PLACE, user: USER, role: "owner", headers: new Headers() }, read);

Deno.test("sign: no charging Stripe account is refused with needs_stripe, nothing stored", async () => {
  const { client, state } = fake(null);
  const res = await sign(client, onboarding(false).read);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.code], [409, false, "needs_stripe"]);
  assertEquals(typeof body.error, "string", "a sentence the page can show");
  assertEquals([state.inserts.length, state.resigns, state.contract], [0, 0, null]);
});

Deno.test("sign: with Stripe charging it signs as before", async () => {
  const { client, state } = fake(null);
  const res = await sign(client, onboarding(true).read);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.outcome, body.contract.signed], [200, true, "signed", true]);
  assertEquals(state.inserts.length, 1);
  assertEquals([state.inserts[0].place_id, state.inserts[0].terms_version, state.inserts[0].currency, state.inserts[0].signer_role], [
    PLACE, LOYALTY_CARDS_TERMS_VERSION, "MXN", "owner",
  ]);
});

Deno.test("sign: a signature already stored stays valid without Stripe, and Stripe is never read", async () => {
  const { client, state } = fake({ signed_at: "2026-11-20T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION });
  const o = onboarding(false);
  const res = await sign(client, o.read);
  const body = await res.json();
  assertEquals([res.status, body.outcome, body.contract.signed], [200, "already_signed", true]);
  assertEquals([o.calls.n, state.inserts.length, state.resigns], [0, 0, 0]);
});

Deno.test("sign: re-signing an outdated agreement is a new signature, so it needs Stripe too", async () => {
  const old = { signed_at: "2026-11-01T00:00:00Z", terms_version: "package-2026-10" };
  const refused = fake(old);
  const no = await sign(refused.client, onboarding(false).read);
  assertEquals([no.status, (await no.json()).code], [409, "needs_stripe"]);
  assertEquals([refused.state.resigns, refused.state.contract], [0, old], "the old row is left as it was");

  const allowed = fake(old);
  const yes = await sign(allowed.client, onboarding(true).read);
  assertEquals([yes.status, (await yes.json()).outcome, allowed.state.resigns], [200, "resigned", 1]);
});

Deno.test("sign: a Stripe read that failed is a 500, never a signature and never a false refusal", async () => {
  const { client, state } = fake(null);
  const res = await sign(client, onboarding(null).read);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.code], [500, false, undefined]);
  assertEquals(state.inserts.length, 0);
});

Deno.test("blocked_by: the first missing step, in the request's own order", () => {
  const ready = { canEdit: true, charging: true, contractSigned: true, supported: true, pending: false, fxError: null };
  assertEquals(creditLineBlock(ready), null);
  assertEquals(creditLineBlock({ ...ready, canEdit: false, charging: false, contractSigned: false }), "not_owner");
  assertEquals(creditLineBlock({ ...ready, charging: false, contractSigned: false }), "stripe_not_charging", "Stripe before the Credit Account");
  assertEquals(creditLineBlock({ ...ready, contractSigned: false, supported: false, pending: true, fxError: "fx_stale" }), "needs_contract", "the Credit Account before currency, pending and the rate");
  assertEquals(creditLineBlock({ ...ready, supported: false, pending: true }), "currency_unsupported");
  assertEquals(creditLineBlock({ ...ready, pending: true, fxError: "fx_stale" }), "pending_exists");
  assertEquals(creditLineBlock({ ...ready, fxError: "fx_stale" }), "fx_stale");
  assertEquals(creditLineBlock({ ...ready, supported: null, fxError: "fx_unavailable" }), "fx_unavailable", "no catalog read");
});
