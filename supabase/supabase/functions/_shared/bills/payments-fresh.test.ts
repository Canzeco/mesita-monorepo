import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { accountForRead, FRESH_SNAPSHOT_MS, isFreshSnapshot } from "../business/payments.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

// Money (MESITA-5466): Credit and Offers answer a live, recently synced Stripe
// account from the stored row, re-read everything else from Stripe, fall back
// to the stored row when Stripe fails, and still 500 when the DB read fails.

const NOW = Date.parse("2026-12-03T00:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const live = { charges_enabled: true, livemode: true };

Deno.test("isFreshSnapshot: only a live row in this mode, synced under five minutes ago", () => {
  assertEquals(isFreshSnapshot({ ...live, updated_at: ago(FRESH_SNAPSHOT_MS - 1000) }, true, NOW), true);
  assertEquals(isFreshSnapshot({ ...live, updated_at: ago(FRESH_SNAPSHOT_MS + 1000) }, true, NOW), false);
  assertEquals(isFreshSnapshot({ ...live, updated_at: ago(0) }, false, NOW), false); // other universe
  assertEquals(isFreshSnapshot({ charges_enabled: false, livemode: true, updated_at: ago(0) }, true, NOW), false); // onboarding
  assertEquals(isFreshSnapshot({ ...live }, true, NOW), false); // no timestamp
  assertEquals(isFreshSnapshot({ ...live, updated_at: "nope" }, true, NOW), false);
  assertEquals(isFreshSnapshot({ ...live, updated_at: ago(-60_000) }, true, NOW), false); // future
  assertEquals(isFreshSnapshot(null, true, NOW), false);
});

const ROW = {
  place_id: "p1",
  stripe_account_id: "acct_1",
  livemode: true,
  account_country: "MX",
  charges_enabled: true,
  details_submitted: true,
  payouts_enabled: true,
  requirements_due: [],
  disabled_reason: null,
};

function admin(read: { data: unknown; error: { message: string } | null }): SupabaseClient {
  return {
    from() {
      const q = {
        select: () => q,
        update: () => q,
        eq: () => q,
        maybeSingle: () => Promise.resolve(read),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

function stripe(answer: "ok" | "fail") {
  const calls: string[] = [];
  const call = ((method: string, path: string) => {
    calls.push(`${method} ${path}`);
    return answer === "ok"
      ? Promise.resolve({ country: "MX", charges_enabled: false, details_submitted: true, payouts_enabled: false, requirements: { currently_due: ["x"] } })
      : Promise.reject(new Error("stripe down"));
  }) as unknown as StripeCall;
  return { call, calls };
}

Deno.test("a fresh live row answers without calling Stripe", async () => {
  const s = stripe("ok");
  const a = await accountForRead(admin({ data: { ...ROW, updated_at: ago(60_000) }, error: null }), "p1", s.call, true, () => {}, NOW);
  assertEquals(s.calls, []);
  assertEquals(a, ROW);
});

Deno.test("a stale row is re-read from Stripe", async () => {
  const s = stripe("ok");
  const a = await accountForRead(admin({ data: { ...ROW, updated_at: ago(FRESH_SNAPSHOT_MS * 2) }, error: null }), "p1", s.call, true, () => {}, NOW);
  assertEquals(s.calls, ["GET accounts/acct_1"]);
  assertEquals(a?.charges_enabled, false);
});

Deno.test("Stripe failing answers the stored row and reports the error", async () => {
  const s = stripe("fail");
  const errors: unknown[] = [];
  const a = await accountForRead(admin({ data: { ...ROW, updated_at: ago(FRESH_SNAPSHOT_MS * 2) }, error: null }), "p1", s.call, true, (e) => errors.push(e), NOW);
  assertEquals(a, ROW);
  assertEquals(errors.length, 1);
});

Deno.test("a failed DB read rejects (the caller's 500); no row is null", async () => {
  await assertRejects(() => accountForRead(admin({ data: null, error: { message: "boom" } }), "p1", stripe("ok").call, true, () => {}, NOW));
  assertEquals(await accountForRead(admin({ data: null, error: null }), "p1", stripe("ok").call, true, () => {}, NOW), null);
});
