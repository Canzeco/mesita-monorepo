// Signing the Commerce account. MESITA-7260: the signature comes before Stripe,
// so the door never reads it. MESITA-7407: it brings no amount either. Legal
// gate, so pinned at the door.
// MESITA-5709: the version and sha256 stored are the newest stored text's.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { contractViewOf, type CreditAccountTerms, LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";
import { signerIp, signLoyaltyCardsContract } from "./loyalty-cards-contract.ts";
import { SEEDED, storedTerms, termsRead } from "./credit-account-terms.fixtures.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const USER = { id: "55555555-5555-4555-8555-555555555555", email: "owner@example.com" } as unknown as AuthedUser;

type Contract = { signed_at: string; terms_version: string; owner_current?: boolean; signed_by?: string; signed_by_email?: string; ip?: string; user_agent?: string } | null;

/** A fake over the tables signing touches. `contract` is the live row; an
 *  insert or a re-sign stores the new one, so the reply's re-read sees it.
 *  A read of the Stripe account, or any write but the signature, fails. */
function fake(start: Contract, currencyOpen = true) {
  const state = {
    /** places.currency, and the owner's picks written to it (MESITA-7561). */
    placeCurrency: "MXN",
    currencyWrites: [] as string[],
    contract: start,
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
      if (table === "place_payment_accounts") throw new Error("signing never reads Stripe");
      // readVoucherPlace: whatever the chain, the place row answers MXN.
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "limit"]) chain[m] = () => chain;
      chain.maybeSingle = () => Promise.resolve({ data: { id: PLACE, currency: state.placeCurrency }, error: null });
      // writePlace: update(patch).eq("id").select().maybeSingle().
      chain.update = (row: { currency: string }) => {
        state.currencyWrites.push(row.currency);
        state.placeCurrency = row.currency;
        const done: Record<string, unknown> = {};
        for (const m of ["eq", "select"]) done[m] = () => done;
        done.maybeSingle = () => Promise.resolve({ data: { id: PLACE }, error: null });
        done.single = done.maybeSingle;
        return done;
      };
      chain.single = chain.maybeSingle;
      return chain;
    },
    rpc: (name: string, args: { p_terms_version: string } & Record<string, unknown>) => {
      if (name === "place_currency_open") return Promise.resolve({ data: currencyOpen, error: null });
      if (name !== "loyalty_cards_contract_resign") throw new Error(`unexpected rpc ${name}`);
      state.resigns++;
      state.resignArgs.push(args);
      sign(args.p_terms_version);
      return Promise.resolve({ error: null });
    },
  } as unknown as SupabaseClient;
  return { client, state };
}

const sign = (client: SupabaseClient, currency?: "MXN" | "USD" | "CAD") =>
  signLoyaltyCardsContract(client, { placeId: PLACE, user: USER, role: "owner", headers: new Headers(), currency });

// MESITA-7561: the owner picks the currency in the terms; the signature locks it.
Deno.test("sign: the owner's currency is set before the signature and signed with it", async () => {
  const { client, state } = fake(null);
  const res = await sign(client, "USD");
  assertEquals([res.status, state.currencyWrites, state.inserts[0].currency], [200, ["USD"], "usd"]);
});

Deno.test("sign: a locked currency is never changed, and nothing is signed", async () => {
  const { client, state } = fake(null, false);
  const res = await sign(client, "CAD");
  const body = await res.json();
  assertEquals([res.status, body.code, state.currencyWrites.length, state.inserts.length], [409, "currency_locked", 0, 0]);
  // The same currency as the place's is no change, so a locked place still signs.
  const same = await sign(client, "MXN");
  assertEquals([same.status, state.currencyWrites.length, state.inserts.length], [200, 0, 1]);
});

Deno.test("sign: a place with no Stripe signs, nothing else is written, and signing again changes nothing", async () => {
  const { client, state } = fake(null);
  const res = await sign(client);
  const body = await res.json();
  assertEquals([res.status, body.ok, body.outcome, body.contract.signed], [200, true, "signed", true]);
  assertEquals([state.inserts[0].place_id, state.inserts[0].terms_version, state.inserts[0].currency, state.inserts[0].signer_role], [
    PLACE, LOYALTY_CARDS_TERMS_VERSION, "mxn", "owner",
  ]);
  const again = await sign(client);
  assertEquals([again.status, (await again.json()).outcome, state.inserts.length], [200, "already_signed", 1]);
});

Deno.test("sign: re-signing an outdated agreement needs no Stripe either", async () => {
  const { client, state } = fake({ signed_at: "2026-11-01T00:00:00Z", terms_version: "package-2026-10" });
  const res = await sign(client);
  assertEquals([res.status, (await res.json()).outcome, state.resigns], [200, "resigned", 1]);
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
