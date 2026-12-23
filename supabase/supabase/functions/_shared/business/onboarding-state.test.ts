// A place's onboarding state (MESITA-5549): three steps, each derived from
// the place's own rows in the payments Stripe mode, and whether a line was
// ever approved (MESITA-5865). Money gate, so pinned.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ReadEnv } from "../integrations/stripe/stripe.ts";
import { LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";
import { SEEDED, storedTerms, termsRead } from "./credit-account-terms.fixtures.ts";
import { everApprovedLineByPlace, readOnboardingState } from "./onboarding-state.ts";

type Err = { message: string } | null;
type Rows = {
  account?: { charges_enabled: boolean; livemode: boolean } | null;
  accountError?: Err;
  contract?: { signed_at: string; terms_version: string } | null;
  contractError?: Err;
  /** The newest stored Commerce account terms version (MESITA-5709); default the seed. */
  terms?: Awaited<ReturnType<typeof storedTerms>>;
  /** Approved, not-ended lines in the place's currency, by livemode. */
  lines?: { livemode: boolean }[];
  linesError?: Err;
  /** Every approved line, ended or not, by place and livemode (MESITA-5865).
   *  Default: the live `lines` above, on PLACE. */
  approved?: { place_id?: string; livemode: boolean; currency?: string; accepted?: boolean; kind?: string }[];
  approvedError?: Err;
  /** places.currency by place (MESITA-5895); default "MXN" for every place. */
  currencies?: Record<string, string | null>;
  placesError?: Err;
};

const PLACE = "11111111-1111-4111-8111-111111111111";

/** A chain fake for the three reads; `seen` records the livemode the credit
 *  line read asked for. */
function fake(rows: Rows) {
  const seen: { lineLivemode: boolean[]; everLivemode: boolean[] } = { lineLivemode: [], everLivemode: [] };
  const client = {
    from: (table: string) => {
      if (table === "credit_account_terms") return termsRead(() => rows.terms ?? SEEDED).chain;
      if (table === "place_credit_lines") {
        return {
          select: () => ({
            in: (_col: string, ids: string[]) => ({
              eq: (_c1: string, livemode: boolean) => ({
                eq: (_c2: string, status: string) => ({
                  eq: (c3: string, kind: string) => ({
                    // MESITA-6751: only lines the owner accepted.
                    not: (col: string, op: string, value: unknown) => {
                      if (c3 !== "kind" || col !== "accepted_at" || op !== "is" || value !== null) throw new Error("unexpected filter");
                      seen.everLivemode.push(livemode);
                      const all = (rows.approved ?? rows.lines ?? []).map((l) => ({ place_id: PLACE, currency: "mxn", accepted: true, kind: "standard", ...l }));
                      const data = all.filter((l) => status === "approved" && l.kind === kind && l.accepted && l.livemode === livemode && ids.includes(l.place_id));
                      return Promise.resolve({ data: rows.approvedError ? null : data, error: rows.approvedError ?? null });
                    },
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "places") {
        return {
          select: () => ({
            in: (_col: string, ids: string[]) =>
              Promise.resolve({
                data: rows.placesError ? null : ids.map((id) => ({ id, currency: rows.currencies && id in rows.currencies ? rows.currencies[id] : "MXN" })),
                error: rows.placesError ?? null,
              }),
          }),
        };
      }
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
            eq: () => ({
              // MESITA-7123: the signature of the open Commerce account only.
              eq: (col: string, status: string) => {
                if (col !== "commerce_accounts.status" || status !== "open") throw new Error("unexpected filter");
                return { is: () => ({ maybeSingle: () => Promise.resolve({ data: rows.contract ?? null, error: rows.contractError ?? null }) }) };
              },
            }),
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
    ever_approved_line: false,
  });
});

Deno.test("each step reads its own rows", async () => {
  const stripeOnly = fake({ account: { charges_enabled: true, livemode: false } });
  assertEquals(await readOnboardingState(stripeOnly.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: false,
    has_approved_line: false,
    ever_approved_line: false,
  });
  const all = fake({ account: { charges_enabled: true, livemode: false }, contract: signed, lines: [{ livemode: false }] });
  assertEquals(await readOnboardingState(all.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: true,
    has_approved_line: true,
    ever_approved_line: true,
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

// MESITA-5709: the current version is the newest stored row. Publishing a new
// one is an insert: a place signed at the old one reads unsigned at once.
Deno.test("a newer stored version makes a signed place unsigned, no deploy", async () => {
  const before = fake({ contract: signed });
  assertEquals((await readOnboardingState(before.client, PLACE, { env: TEST_MODE, steps: ["credit_account_signed"] })), { credit_account_signed: true });
  const terms = await storedTerms("package-2027-01", "Mesita credits agreement (version package-2027-01).");
  const after = fake({ contract: signed, terms });
  assertEquals((await readOnboardingState(after.client, PLACE, { env: TEST_MODE, steps: ["credit_account_signed"] })), { credit_account_signed: false });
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
    ever_approved_line: true,
  });
  assertEquals(a.seen.lineLivemode, [false]);

  // Premier test, payments live: the same test rows are another universe's.
  const paymentsLive = env({ STRIPE_MODE: "test", PAYMENTS_STRIPE_MODE: "live", STRIPE_ALLOW_LIVE: "true" });
  const b = fake(testRows);
  const state = await readOnboardingState(b.client, PLACE, { env: paymentsLive });
  assertEquals(state.stripe_ready, false);
  assertEquals(state.has_approved_line, false);
  assertEquals(state.ever_approved_line, false);
  assertEquals(b.seen.lineLivemode, [true]);
  assertEquals(b.seen.everLivemode, [true]);
});

Deno.test("a failed read is unknown (null) for its own step only, never thrown", async () => {
  const boom = { message: "boom" };
  const account = fake({ accountError: boom, contract: signed, lines: [{ livemode: false }] });
  assertEquals(await readOnboardingState(account.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: null,
    credit_account_signed: true,
    has_approved_line: true,
    ever_approved_line: true,
  });
  const contract = fake({ account: { charges_enabled: true, livemode: false }, contractError: boom });
  assertEquals(await readOnboardingState(contract.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: null,
    has_approved_line: false,
    ever_approved_line: false,
  });
  const lines = fake({ account: { charges_enabled: true, livemode: false }, linesError: boom });
  assertEquals(await readOnboardingState(lines.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: true,
    credit_account_signed: false,
    has_approved_line: null,
    ever_approved_line: false,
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
    contract: Promise.resolve({
      signed: false,
      outdated: true,
      signed_at: "2026-11-01T00:00:00Z",
      terms_version: "an-older-version",
      signed_by_email: null,
      signed_by_mesita: false,
      signed_text: null,
      current_version: LOYALTY_CARDS_TERMS_VERSION,
      new_owner: false,
    }),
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

// MESITA-5865: the Business menu's gate is one-way. A place whose only line
// was approved and later ended has no live line, but it held one: it keeps
// Offers and Credit. A request still pending, or one rejected, never counts.
Deno.test("a line approved and later ended still counts as ever approved; a live line is not needed", async () => {
  const ended = fake({ account: { charges_enabled: false, livemode: false }, contract: signed, lines: [], approved: [{ livemode: false }] });
  assertEquals(await readOnboardingState(ended.client, PLACE, { env: TEST_MODE }), {
    stripe_ready: false,
    credit_account_signed: true,
    has_approved_line: false,
    ever_approved_line: true,
  });
  // Approved only in the other Stripe mode: not this universe's line.
  // MESITA-6751: approved but never accepted by the owner was never held.
  const waiting = fake({ lines: [], approved: [{ livemode: false, accepted: false }] });
  assertEquals((await readOnboardingState(waiting.client, PLACE, { env: TEST_MODE })).ever_approved_line, false);
  const other = fake({ lines: [], approved: [{ livemode: true }] });
  assertEquals((await readOnboardingState(other.client, PLACE, { env: TEST_MODE })).ever_approved_line, false);
  // A failed read is unknown, never a false "never approved".
  const failed = fake({ approvedError: { message: "boom" } });
  assertEquals((await readOnboardingState(failed.client, PLACE, { env: TEST_MODE })).ever_approved_line, null);
});

Deno.test("everApprovedLineByPlace answers every place asked, in one read", async () => {
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const { client, seen } = fake({ approved: [{ livemode: false }] });
  const map = await everApprovedLineByPlace(client, [PLACE, OTHER], false);
  assertEquals(map && Object.fromEntries(map), { [PLACE]: true, [OTHER]: false });
  assertEquals(seen.everLivemode, [false]);
  assertEquals(Object.fromEntries((await everApprovedLineByPlace(client, [], false)) ?? []), {});
  const failed = fake({ approvedError: { message: "boom" } });
  assertEquals(await everApprovedLineByPlace(failed.client, [PLACE], false), null);
});

// MESITA-7752: Future Sales capacity is optional in setup and never ends it.
Deno.test("a live Future Sales capacity line alone does not finish setup", async () => {
  const { client } = fake({ approved: [{ livemode: false, kind: "special" }] });
  assertEquals(Object.fromEntries((await everApprovedLineByPlace(client, [PLACE], false)) ?? []), { [PLACE]: false });
});

// MESITA-5895: the gate reads the place's currency, as has_approved_line does.
Deno.test("everApprovedLineByPlace counts only lines in the place's currency; a failed place read is unknown", async () => {
  const OTHER = "22222222-2222-4222-8222-222222222222";
  // PLACE moved from MXN to USD after its line was approved: it opens nothing.
  const moved = fake({ approved: [{ livemode: false, currency: "mxn" }, { place_id: OTHER, livemode: false, currency: "usd" }], currencies: { [PLACE]: "USD", [OTHER]: "USD" } });
  const map = await everApprovedLineByPlace(moved.client, [PLACE, OTHER], false);
  assertEquals(map && Object.fromEntries(map), { [PLACE]: false, [OTHER]: true });
  assertEquals((await readOnboardingState(moved.client, PLACE, { env: TEST_MODE, steps: ["ever_approved_line"] })).ever_approved_line, false);
  // A place with no currency matches nothing.
  const none = fake({ approved: [{ livemode: false, currency: "mxn" }], currencies: { [PLACE]: null } });
  assertEquals(Object.fromEntries((await everApprovedLineByPlace(none.client, [PLACE], false)) ?? []), { [PLACE]: false });
  const failed = fake({ approved: [{ livemode: false }], placesError: { message: "boom" } });
  assertEquals(await everApprovedLineByPlace(failed.client, [PLACE], false), null);
});
