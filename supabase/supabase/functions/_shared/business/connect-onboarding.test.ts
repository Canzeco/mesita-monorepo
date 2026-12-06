// MESITA-6171 — "Connect Stripe" (startPaymentOnboarding, connectCountryFor):
// the one Connect account a place gets, with its idempotency key, stored
// once. Money-adjacent (Stripe), so pinned with a fake database and a fake
// Stripe caller.

import { assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import {
  type ReadEnv,
  type StripeCall,
  StripeError,
} from "../integrations/stripe/stripe.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import {
  connectCountryFor,
  startPaymentOnboarding,
} from "./connect-onboarding.ts";

const PLACE = "00000000-0000-4000-8000-0000000a6171";
const USER = {
  id: "00000000-0000-4000-8000-0000000b6171",
  emailLower: "owner@example.com",
} as unknown as AuthedUser;
const TEST_ENV: ReadEnv = (n) =>
  ({
    PAYMENTS_STRIPE_MODE: "test",
    STRIPE_SECRET_KEY_TEST: "sk_test_x",
  } as Record<string, string>)[n];
const NO_KEY: ReadEnv = () => undefined;
const INPUT = {
  country: "MX" as const,
  returnUrl: "https://mesita.ai/business/payments",
};

function stripeFake() {
  const calls: Array<
    {
      method: string;
      path: string;
      params?: Record<string, unknown>;
      idempotencyKey?: string;
    }
  > = [];
  const call: StripeCall = (method, path, params, opts) => {
    calls.push({ method, path, params, idempotencyKey: opts?.idempotencyKey });
    return Promise.resolve(
      path === "accounts"
        ? { id: "acct_new", country: "MX" }
        : { url: "https://connect.stripe.com/setup/x" },
    );
  };
  return { call, calls };
}

Deno.test("no Stripe key: 503 stripe_off, nothing read or written", async () => {
  const d = fakeAdmin({});
  const s = stripeFake();
  const res = await startPaymentOnboarding(
    d.client,
    { placeId: PLACE, user: USER },
    INPUT,
    { env: NO_KEY, stripe: s.call },
  );
  assertEquals([res.status, (await res.json()).code], [503, "stripe_off"]);
  assertEquals([d.ops.length, s.calls.length], [0, 0]);
});

Deno.test("a place with no account gets one Connect account (idempotency key) stored once, then a link", async () => {
  const d = fakeAdmin({
    table: (op) =>
      op.kind === "insert"
        ? {
          data: {
            place_id: PLACE,
            stripe_account_id: "acct_new",
            livemode: false,
          },
        }
        : { data: null },
  });
  const s = stripeFake();
  const res = await startPaymentOnboarding(
    d.client,
    { placeId: PLACE, user: USER },
    INPUT,
    { env: TEST_ENV, stripe: s.call },
  );
  assertEquals([res.status, (await res.json()).url], [
    200,
    "https://connect.stripe.com/setup/x",
  ]);
  const creates = s.calls.filter((c) => c.path === "accounts");
  assertEquals(creates.length, 1);
  assertEquals(creates[0].idempotencyKey, `connect:${PLACE}:test:express`);
  assertEquals(s.calls.filter((c) => c.path === "account_links").length, 1);
  const stored = d.ops.filter((o) =>
    o.table === "place_payment_accounts" && o.kind === "insert"
  );
  assertEquals(stored.length, 1);
  assertEquals(
    (stored[0].payload as { stripe_account_id: string }).stripe_account_id,
    "acct_new",
  );
});

Deno.test("a place that has an account in this mode creates none: it only gets a link", async () => {
  const d = fakeAdmin({
    table: () => ({
      data: {
        place_id: PLACE,
        stripe_account_id: "acct_old",
        livemode: false,
        charges_enabled: false,
      },
    }),
  });
  const s = stripeFake();
  const res = await startPaymentOnboarding(
    d.client,
    { placeId: PLACE, user: USER },
    INPUT,
    { env: TEST_ENV, stripe: s.call },
  );
  assertEquals(res.status, 200);
  assertEquals(s.calls.map((c) => c.path), ["account_links"]);
  assertEquals(s.calls[0].params?.account, "acct_old");
  assertEquals(d.ops.filter((o) => o.kind !== "select").length, 0);
});

Deno.test("Stripe failing answers 502 with one plain sentence", async () => {
  const d = fakeAdmin({ table: () => ({ data: null }) });
  const boom: StripeCall = () =>
    Promise.reject(
      new StripeError(
        "accounts",
        "invalid_request_error",
        "x",
        400,
        "secret detail",
      ),
    );
  const res = await startPaymentOnboarding(
    d.client,
    { placeId: PLACE, user: USER },
    INPUT,
    { env: TEST_ENV, stripe: boom },
  );
  const body = await res.json();
  assertEquals([res.status, body.code], [502, "stripe"]);
  assertEquals(String(body.error).includes("secret detail"), false);
});

Deno.test("the account's country: the body's, else the place's currency's; a failed read is a 500", async () => {
  const placeRow = (currency: string) =>
    fakeAdmin({
      table: () => ({
        data: {
          id: PLACE,
          name: "P",
          state: "active",
          currency,
          boost_tier: null,
          profile_photo: null,
        },
      }),
      rpc: () => ({ data: null }),
    });
  assertEquals(
    await connectCountryFor(placeRow("usd").client, PLACE, undefined),
    { country: "US" },
  );
  assertEquals(await connectCountryFor(placeRow("mxn").client, PLACE, "CA"), {
    country: "CA",
  });
  const broken = fakeAdmin({ table: () => ({ error: { message: "boom" } }) });
  const res = await connectCountryFor(broken.client, PLACE, undefined);
  assertEquals(res instanceof Response ? res.status : 0, 500);
});
