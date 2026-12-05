// A place's onboarding state (MESITA-5549): three steps, each derived from
// the place's own rows in the payments Stripe mode. Money gate, so pinned.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ReadEnv } from "../integrations/stripe/stripe.ts";
import { LOYALTY_CARDS_TERMS_VERSION } from "./payments.ts";
import { readOnboardingState } from "./onboarding-state.ts";

type Err = { message: string } | null;
type Rows = {
  account?: { charges_enabled: boolean; livemode: boolean } | null;
  accountError?: Err;
  contract?: { signed_at: string; terms_version: string } | null;
  contractError?: Err;
  /** Approved, not-ended lines in the place's currency, by livemode. */
  lines?: { livemode: boolean }[];
  linesError?: Err;
};

const PLACE = "11111111-1111-4111-8111-111111111111";

/** A chain fake for the three reads; `seen` records the livemode the credit
 *  line read asked for. */
function fake(rows: Rows) {
  const seen: { lineLivemode: boolean[] } = { lineLivemode: [] };
  const client = {
    from: (table: string) => {
      if (table === "place_payment_accounts") {
        return {
          select: () => ({
            in: () => Promise.resolve({ data: rows.account ? [{ place_id: PLACE, ...rows.account }] : [], error: rows.accountError ?? null }),
          }),
        };
      }
      if (table === "loyalty_cards_contracts") {
        return {
          select: () => ({
            eq: () => ({ is: () => ({ maybeSingle: () => Promise.resolve({ data: rows.contract ?? null, error: rows.contractError ?? null }) }) }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
    rpc: (name: string, args: { p_place_id: string; p_livemode: boolean }) => {
      if (name !== "place_credit_lines_live") throw new Error(`unexpected rpc ${name}`);
      seen.lineLivemode.push(args.p_livemode);
      const data = (rows.lines ?? []).filter((l) => l.livemode === args.p_livemode).map((_, i) => ({ id: `line-${i}` }));
      return { select: () => ({ limit: (n: number) => Promise.resolve({ data: rows.linesError ? null : data.slice(0, n), error: rows.linesError ?? null }) }) };
    },
  } as unknown as SupabaseClient;
  return { client, seen };
}

const env = (vars: Record<string, string>): ReadEnv => (name) => vars[name];
const TEST_MODE = env({ PAYMENTS_STRIPE_MODE: "test" });
const signed = { signed_at: "2026-12-01T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION };

Deno.test("a new place has done none of the three steps", async () => {
  const { client } = fake({});
  assertEquals(await readOnboardingState(client, PLACE, { env: TEST_MODE }), {
    stripe_ready: false,
    credit_account_signed: false,
    has_approved_line: false,
  });
});

Deno.test("each step reads its own rows", async () => {
  const stripeOnly = fake({ account: { charges_enabled: true, livemode: false } });
  assertEquals(await readOnboardingState(stripeOnly.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: false,
    has_approved_line: false,
  });
  const all = fake({ account: { charges_enabled: true, livemode: false }, contract: signed, lines: [{ livemode: false }] });
  assertEquals(await readOnboardingState(all.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: true,
    has_approved_line: true,
  });
});

Deno.test("an account that cannot charge yet is not ready; an outdated signature is not signed", async () => {
  const { client } = fake({
    account: { charges_enabled: false, livemode: false },
    contract: { signed_at: "2026-11-01T00:00:00Z", terms_version: "an-older-version" },
  });
  const state = await readOnboardingState(client, PLACE, { env: TEST_MODE });
  assertEquals(state.stripe_ready, false);
  assertEquals(state.credit_account_signed, false);
});

// The bug this issue fixes: business-place-get read Premier's mode
// (STRIPE_MODE). The two switches are independent, so set them apart.
Deno.test("the state follows the payments mode, not Premier's", async () => {
  const testRows: Rows = { account: { charges_enabled: true, livemode: false }, contract: signed, lines: [{ livemode: false }] };

  // Premier live, payments test: the place's test rows count.
  const premierLive = env({ STRIPE_MODE: "live", PAYMENTS_STRIPE_MODE: "test", STRIPE_ALLOW_LIVE: "true" });
  const a = fake(testRows);
  assertEquals(await readOnboardingState(a.client, PLACE, { env: premierLive }), {
    stripe_ready: true,
    credit_account_signed: true,
    has_approved_line: true,
  });
  assertEquals(a.seen.lineLivemode, [false]);

  // Premier test, payments live: the same test rows are another universe's.
  const paymentsLive = env({ STRIPE_MODE: "test", PAYMENTS_STRIPE_MODE: "live", STRIPE_ALLOW_LIVE: "true" });
  const b = fake(testRows);
  const state = await readOnboardingState(b.client, PLACE, { env: paymentsLive });
  assertEquals(state.stripe_ready, false);
  assertEquals(state.has_approved_line, false);
  assertEquals(b.seen.lineLivemode, [true]);
});

Deno.test("a failed read is unknown (null) for its own step only, never thrown", async () => {
  const boom = { message: "boom" };
  const account = fake({ accountError: boom, contract: signed, lines: [{ livemode: false }] });
  assertEquals(await readOnboardingState(account.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: null,
    credit_account_signed: true,
    has_approved_line: true,
  });
  const contract = fake({ account: { charges_enabled: true, livemode: false }, contractError: boom });
  assertEquals(await readOnboardingState(contract.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: null,
    has_approved_line: false,
  });
  const lines = fake({ account: { charges_enabled: true, livemode: false }, linesError: boom });
  assertEquals(await readOnboardingState(lines.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: false,
    has_approved_line: null,
  });
});

// MESITA-5633: one reader for every caller. A door asks for its own steps;
// the Payments page hands over the rows it already read.
Deno.test("only the steps asked for are read; rows the caller holds are not read again", async () => {
  const none = {
    from: (table: string) => {
      throw new Error(`unexpected read of ${table}`);
    },
    rpc: (name: string) => {
      throw new Error(`unexpected rpc ${name}`);
    },
  } as unknown as SupabaseClient;
  const state = await readOnboardingState(none, PLACE, {
    env: TEST_MODE,
    steps: ["stripe_ready", "credit_account_signed"],
    account: Promise.resolve({ charges_enabled: true, livemode: false }),
    contract: Promise.resolve({ signed: false, outdated: true, signed_at: "2026-11-01T00:00:00Z", terms_version: "an-older-version" }),
  });
  assertEquals(state, { stripe_ready: true, credit_account_signed: false });

  // A row from the other Stripe mode does not charge here.
  const otherMode = await readOnboardingState(none, PLACE, {
    env: TEST_MODE,
    steps: ["stripe_ready"],
    account: Promise.resolve({ charges_enabled: true, livemode: true }),
  });
  assertEquals(otherMode, { stripe_ready: false });

  const failed = await readOnboardingState(none, PLACE, { env: TEST_MODE, steps: ["stripe_ready"], account: Promise.reject(new Error("boom")) });
  assertEquals(failed, { stripe_ready: null });
});

Deno.test("business-place-get reads the mode through this module, never Premier's", async () => {
  const source = await Deno.readTextFile(new URL("../../business-place-get/index.ts", import.meta.url));
  assertEquals(source.includes("readOnboardingState(admin, placeId)"), true);
  assertEquals(/boostLivemode\s*\(|import[^;]*boostLivemode/.test(source), false);
  assertEquals(source.includes("can_sell: onboarding.stripe_ready"), true);
});
