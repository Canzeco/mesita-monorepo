import { assert, assertEquals } from "jsr:@std/assert@1";
import { withGuestOffers } from "./vouchers.ts";
import { withVouchersUpTo } from "../business/payments.ts";
import { VOUCHER_CATALOG } from "./money.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const GUEST = "22222222-2222-4222-8222-222222222222";

function query(data: unknown) {
  const done = Promise.resolve({ data, error: null });
  const self = {
    select: () => self,
    eq: () => self,
    in: () => self,
    not: () => self,
    gt: () => self,
    is: () => self,
    maybeSingle: () => done,
    then: done.then.bind(done),
  };
  return self;
}

function admin(opts: { paused: boolean; handle: string | null; followers: number }) {
  const settings = {
    place_id: PLACE,
    stripe_payments: true,
    loyalty_cards: true,
    prepayments: true,
    voucher_200: true,
    voucher_1000: true,
    voucher_5000: true,
    voucher_welcome: true,
  };
  return {
    from(table: string) {
      if (table === "wallet_purchases" || table === "wallet_payments") return query([]);
      if (table === "consumers") {
        return query({
          instagram_handle: opts.handle,
          instagram_followers_count: opts.followers,
          deleted_at: null,
        });
      }
      if (table === "app_config") {
        return query({
          money_config: { buying_paused: opts.paused },
        });
      }
      if (table === "place_payment_settings") return query([settings]);
      if (table === "place_payment_accounts") {
        return query([{ place_id: PLACE, charges_enabled: true, livemode: false }]);
      }
      return query([]);
    },
  };
}

Deno.test("withGuestOffers keeps a Welcome the guest never bought", async () => {
  Deno.env.set("PAYMENTS_STRIPE_MODE", "test");
  const rows = await withGuestOffers(
    admin({ paused: false, handle: null, followers: 0 }) as never,
    GUEST,
    [{ id: PLACE, offers: { sell: ["voucher_welcome", "voucher_200"] as const } }],
  );
  assertEquals(rows[0].offers.sell, ["voucher_welcome", "voucher_200"]);
});

Deno.test("withVouchersUpTo sells nothing while buying is paused", async () => {
  Deno.env.set("PAYMENTS_STRIPE_MODE", "test");
  const open = await withVouchersUpTo(admin({ paused: false, handle: "ana", followers: 5000 }) as never, [{ id: PLACE }]);
  assert(open[0].offers.sell.includes("voucher_200"), "an open place sells Small");
  const paused = await withVouchersUpTo(admin({ paused: true, handle: "ana", followers: 5000 }) as never, [{ id: PLACE }]);
  assertEquals(paused[0].offers.sell, []);
});

// No Story chip since MESITA-4641 (Stories are gone); Welcome is back (MESITA-4645).
// The Welcome slide left with MESITA-4702 (Welcome is a cashback line).
const CHIP_KEYS = ["voucher_200", "voucher_1000", "voucher_5000"];

Deno.test("chip percents match VOUCHER_CATALOG bonus_bps", async () => {
  const offers = await Deno.readTextFile(new URL("../../../../../packages/place-profile/src/lib/offers.ts", import.meta.url));
  for (const key of CHIP_KEYS) {
    // MESITA-5134: the catalog's fallbacks are the package (OFFER_PACKAGE), not literals.
    const bps = VOUCHER_CATALOG[key as keyof typeof VOUCHER_CATALOG].bonus_bps;
    const standard = offers.match(new RegExp(`${key}:\\s*(\\d+)`));
    const slide = offers.match(new RegExp(`bonus:\\s*(\\d+),\\s*voucher:\\s*"${key}"`));
    const pct = standard ? Number(standard[1]) : slide ? Number(slide[1]) : null;
    assertEquals(pct, bps / 100, key);
  }
});

Deno.test("the catalog and map lists never call getUser", async () => {
  for (const path of ["consumer-web-list-catalog/index.ts", "consumer-web-list-places/index.ts", "_shared/discovery/catalog-list.ts", "_shared/discovery/map-list.ts"]) {
    const src = await Deno.readTextFile(new URL(`../../${path}`, import.meta.url));
    assertEquals(/getUser|getAuthedUser|getOptionalAuthedUser/.test(src), false, path);
  }
});
