// MESITA-6171 — expressPaySetup's refusals before any Stripe call: an
// inactive place is a 404, a place that cannot sell is "available: false",
// and a server with no Stripe key answers 503 (never a button that cannot
// charge). Money surface, so pinned with a fake database.

import { assertEquals } from "jsr:@std/assert@1";
import type { ReadEnv } from "../integrations/stripe/stripe.ts";
import {
  fakeAdmin,
  type FakeOp,
  type FakeResult,
} from "../testing/fake-admin.ts";
import { expressPaySetup } from "./express-setup.ts";

const PLACE = "00000000-0000-4000-8000-0000000a6172";
const USER = { id: "00000000-0000-4000-8000-0000000b6172" };
const ITEMS = [{ voucher: "voucher_200" as const, qty: 1 }];
const NO_KEY: ReadEnv = () => undefined;
const KEYED: ReadEnv = (n) =>
  ({
    PAYMENTS_STRIPE_MODE: "test",
    STRIPE_SECRET_KEY_TEST: "sk_test_x",
  } as Record<string, string>)[n];

/** app_config answers the express wallets; places answers the place (or none). */
function db(
  place: Record<string, unknown> | null,
  wallets: string[] = ["apple_pay", "google_pay"],
) {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "app_config") {
        return { data: { money_config: { express_wallets: wallets } } };
      }
      if (op.table === "places") return { data: place };
      return { data: null };
    },
  });
}

Deno.test("express wallets switched off: not available, nothing else read", async () => {
  const d = db(null, []);
  const res = await expressPaySetup(d.client, USER, {
    placeId: PLACE,
    items: ITEMS,
  }, KEYED);
  assertEquals(await res.json(), {
    ok: true,
    available: false,
    code: "disabled",
  });
  assertEquals(d.ops.some((o) => o.table === "places"), false);
});

Deno.test("an inactive or unknown place answers 404, before any Stripe key is looked at", async () => {
  for (
    const place of [null, {
      id: PLACE,
      name: "P",
      state: "paused",
      currency: "mxn",
      boost_tier: null,
      profile_photo: null,
    }]
  ) {
    const res = await expressPaySetup(db(place).client, USER, {
      placeId: PLACE,
      items: ITEMS,
    }, NO_KEY);
    assertEquals(res.status, 404);
  }
});

const PLACE_ROW = {
  id: PLACE,
  name: "P",
  state: "active",
  currency: "mxn",
  boost_tier: null,
  profile_photo: null,
};
const SETTINGS = {
  stripe_payments: true,
  pay_cards: true,
  prepayments: true,
  loyalty_cards: false,
  cash_payments: true,
  voucher_welcome: false,
  voucher_200: true,
  voucher_1000: false,
  voucher_5000: false,
};
const ACCOUNT = {
  place_id: PLACE,
  stripe_account_id: "acct_place",
  livemode: false,
  account_country: "MX",
  charges_enabled: true,
  details_submitted: true,
  payouts_enabled: true,
  requirements_due: [],
  disabled_reason: null,
};

/** A place that sells Small and whose Stripe account charges. */
function selling(account: Record<string, unknown> | null = ACCOUNT) {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "app_config") {
        return { data: { money_config: { express_wallets: ["apple_pay"] } } };
      }
      if (op.table === "places") return { data: PLACE_ROW };
      if (op.table === "place_settings") return { data: SETTINGS };
      if (op.table === "place_payment_accounts") return { data: account };
      return { data: null };
    },
    rpc: () => ({ data: null }),
  });
}

Deno.test("no account that charges: not available, no Stripe call", async () => {
  const res = await expressPaySetup(selling(null).client, USER, {
    placeId: PLACE,
    items: ITEMS,
  }, KEYED);
  const body = await res.json();
  assertEquals([res.status, body.available], [200, false]);
});

Deno.test("an account that charges but no Stripe key on the server: 503, never a button that cannot charge", async () => {
  const res = await expressPaySetup(selling().client, USER, {
    placeId: PLACE,
    items: ITEMS,
  }, NO_KEY);
  assertEquals(res.status, 503);
});
