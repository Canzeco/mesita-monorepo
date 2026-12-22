// MESITA-5694 — the place read's `can_upgrade`. Open to every viewer on
// every place since MESITA-6931 (anyone may buy Premier, owned or not). It
// must say what the purchase gate (consumer-premier-refill-start) does for
// the same place and viewer, so the case below asks the gate over one
// in-memory database, Stripe a recording fake.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { startRefill } from "../premier/refill-checkout.ts";
import { PLACE_CAN_UPGRADE, placeTakesBids } from "./place-detail.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";

const PLACE = "00000000-0000-4000-8000-0000000000aa";
const OWNER = "00000000-0000-4000-8000-00000000b001";
const EDITOR = "00000000-0000-4000-8000-00000000b002";
const GUEST = "00000000-0000-4000-8000-00000000b003";

type Seat = {
  id: string;
  place_id: string;
  consumer_id: string;
  method: "phone_code";
  role: "owner" | "editor";
  verified_at: string;
  expires_at: string;
  revoked_at: string | null;
};

const seat = (
  consumer_id: string,
  role: Seat["role"],
  over: Partial<Seat> = {},
): Seat => ({
  id: crypto.randomUUID(),
  place_id: PLACE,
  consumer_id,
  method: "phone_code",
  role,
  verified_at: "2026-11-01T00:00:00Z",
  expires_at: "infinity",
  revoked_at: null,
  ...over,
});

const user = (id: string) =>
  ({ id, email: null, emailLower: null, phone: null }) as unknown as AuthedUser;

/** place_members answers its unrevoked seats (the query's own filter) or a
 *  failure; premier_refill_purchases keeps what is inserted. */
function world(seats: Seat[], opts: { seatsError?: string } = {}) {
  const purchases: Record<string, unknown>[] = [];
  const admin = {
    rpc: (name: string) => {
      assertEquals(name, "premier_refill_check");
      return Promise.resolve({
        data: {
          result: "ok",
          level: 0,
          name: "Taqueria",
          already: false,
          until: "2027-12-04T00:00:00Z",
        },
        error: null,
      });
    },
    from: (table: string) => {
      let inserted: Record<string, unknown> | null = null;
      let updating = false;
      const answer = () => {
        // MESITA-6375: the purchase gate needs the Admin › Pricing row.
        if (table === "platform_prices") {
          return {
            data: { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 9900 }, premier_max_cents: { default: 99900 }, updated_at: "t", updated_by: "migration" },
            error: null,
          };
        }
        if (table === "place_members") {
          return opts.seatsError
            ? { data: null, error: { message: opts.seatsError } }
            : { data: seats.filter((s) => s.revoked_at === null), error: null };
        }
        if (inserted) return { data: inserted, error: null };
        // The open purchase the session is written onto (setRefillSession).
        if (updating && table === "premier_refill_purchases") {
          return { data: [{ id: "purchase-1" }], error: null };
        }
        return {
          data: table === "premier_refill_purchases" ? [] : null,
          error: null,
        };
      };
      const c: Record<string, unknown> = {};
      for (
        const m of [
          "select",
          "eq",
          "is",
          "in",
          "gt",
          "lt",
          "order",
          "limit",
          "upsert",
        ]
      ) c[m] = () => c;
      c.update = () => ((updating = true), c);
      c.insert = (row: Record<string, unknown>) => {
        inserted = { id: `purchase-${purchases.length + 1}`, ...row };
        if (table === "premier_refill_purchases") purchases.push(inserted);
        return c;
      };
      c.single = () => Promise.resolve(answer());
      c.maybeSingle = () =>
        Promise.resolve(inserted || table === "platform_prices" ? answer() : { data: null, error: null });
      c.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) =>
        Promise.resolve(answer()).then(ok, no);
      return c;
    },
  } as unknown as SupabaseClient;
  const stripe: StripeCall = (_method, path) =>
    Promise.resolve(
      path === "customers"
        ? { id: "cus_1" }
        : { id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" },
    );
  return { admin, stripe, purchases };
}

/** The gate's answer for a signed-in viewer: did a Checkout open? */
async function gateOpens(seats: Seat[], who: string): Promise<boolean> {
  const w = world(seats);
  const res = await startRefill(
    { admin: w.admin, user: user(who) },
    { placeId: PLACE, tier: 1, returnUrl: "https://mesita.ai/place/x" },
    { stripe: w.stripe, livemode: false },
  );
  const body = await res.json() as Record<string, unknown>;
  return res.status === 200 && body.ok === true;
}

Deno.test("can_upgrade (MESITA-6931): open to every viewer, and the purchase gate opens for each", async () => {
  assertEquals(PLACE_CAN_UPGRADE, true);
  const places: Record<string, Seat[]> = {
    unclaimed: [],
    "editor only": [seat(EDITOR, "editor")],
    claimed: [seat(OWNER, "owner"), seat(EDITOR, "editor")],
    "owner revoked": [
      seat(OWNER, "owner", { revoked_at: "2026-12-01T00:00:00Z" }),
    ],
  };
  for (const [name, seats] of Object.entries(places)) {
    for (const who of [OWNER, EDITOR, GUEST]) {
      assertEquals(await gateOpens(seats, who), PLACE_CAN_UPGRADE, `${name} / ${who}`);
    }
  }
});

// MESITA-6568 — the place read's `bids`: Bid Credits shows only with the
// `bids` flag on AND place_settings.bids on; anything else fails closed.
function bidsWorld(
  flag: boolean,
  settings: { data: { bids: boolean } | null; error: { message: string } | null },
  /** The place's Commerce account row; the default charges in this mode. */
  account: { charges_enabled: boolean } | null | "fails" = { charges_enabled: true },
) {
  const reads: string[] = [];
  const answer = (table: string) =>
    table === "app_config" ? { data: { feature_flags: { bids: flag } }, error: null } : settings;
  const accounts = account === "fails"
    ? { data: null, error: { message: "boom" } }
    : { data: account ? [{ place_id: PLACE, livemode: paymentsLivemode(), ...account }] : [], error: null };
  const admin = {
    from(table: string) {
      reads.push(table);
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => table === "place_payment_accounts" ? Promise.resolve(accounts) : chain,
        maybeSingle: () => Promise.resolve(answer(table)),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
  return { admin, reads };
}

Deno.test("bids: true only with the flag on, place_settings.bids on and the Commerce account charging; fails closed otherwise", async () => {
  const off = bidsWorld(false, { data: { bids: true }, error: null });
  assertEquals(await placeTakesBids(off.admin, PLACE), false);
  assertEquals(off.reads, ["app_config"]);
  const on = { data: { bids: true }, error: null };
  assertEquals(await placeTakesBids(bidsWorld(true, { data: { bids: false }, error: null }).admin, PLACE), false);
  assertEquals(await placeTakesBids(bidsWorld(true, on).admin, PLACE), true);
  assertEquals(await placeTakesBids(bidsWorld(true, { data: null, error: null }).admin, PLACE), false);
  assertEquals(await placeTakesBids(bidsWorld(true, { data: null, error: { message: "boom" } }).admin, PLACE), false);
  // MESITA-7673: no Commerce account, one still onboarding, or a failed read: no bid here.
  assertEquals(await placeTakesBids(bidsWorld(true, on, null).admin, PLACE), false);
  assertEquals(await placeTakesBids(bidsWorld(true, on, { charges_enabled: false }).admin, PLACE), false);
  assertEquals(await placeTakesBids(bidsWorld(true, on, "fails").admin, PLACE), false);
});
