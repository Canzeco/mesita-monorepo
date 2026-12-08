// MESITA-5668 — who may buy an Upgrade. Before a place is claimed anyone may,
// as a sponsor; once it has a live owner only that guest may. Everyone else
// gets 403 owner_only from consumer-premier-refill-start with no purchase row
// and no Stripe call, and consumer-premier-refill-get shows them no pack to
// press. The database is an in-memory stand-in, Stripe a recording fake.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { mayBuyRefill, startRefill } from "./refill-checkout.ts";
import { readRefill } from "./refill-read.ts";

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

const seat = (consumer_id: string, role: Seat["role"], over: Partial<Seat> = {}): Seat => ({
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

const user = (id: string) => ({ id, email: null, emailLower: null, phone: null }) as unknown as AuthedUser;

/** place_members answers its unrevoked seats (the query's own filter),
 *  premier_refill_purchases keeps what is inserted, everything else is empty.
 *  `duringCheck` runs while premier_refill_check is in flight. */
function world(seats: Seat[], opts: { duringCheck?: () => void; seatsError?: string; prices?: "missing" | "error"; countryError?: boolean } = {}) {
  const purchases: Record<string, unknown>[] = [];
  const stripeCalls: string[] = [];
  const admin = {
    rpc: async (name: string) => {
      // MESITA-6375: a charge door reads the place's country strictly.
      if (name === "place_country") return opts.countryError ? { data: null, error: { message: "boom" } } : { data: null, error: null };
      assertEquals(name, "premier_refill_check");
      await Promise.resolve();
      opts.duringCheck?.();
      return { data: { result: "ok", level: 0, name: "Taqueria", already: false, until: "2027-12-04T00:00:00Z" }, error: null };
    },
    from: (table: string) => {
      let inserted: Record<string, unknown> | null = null;
      let updating = false;
      const answer = () => {
        // MESITA-6375: a charge door needs the Admin › Pricing row.
        if (table === "platform_prices" && opts.prices === "error") return { data: null, error: { message: "boom" } };
        if (table === "platform_prices" && opts.prices === "missing") return { data: null, error: null };
        if (table === "platform_prices") return { data: { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 9900 }, premier_max_cents: { default: 99900 }, updated_at: "2026-12-08T00:00:00Z", updated_by: "migration" }, error: null };
        if (table === "place_members") {
          return opts.seatsError
            ? { data: null, error: { message: opts.seatsError } }
            : { data: seats.filter((s) => s.revoked_at === null), error: null };
        }
        if (inserted) return { data: inserted, error: null };
        // The open purchase the session is written onto (setRefillSession).
        if (updating && table === "premier_refill_purchases") return { data: [{ id: "purchase-1" }], error: null };
        return { data: table === "premier_refill_purchases" || table === "place_manual_premier" ? [] : null, error: null };
      };
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "gt", "lt", "order", "limit", "upsert"]) c[m] = () => c;
      c.update = () => ((updating = true), c);
      c.insert = (row: Record<string, unknown>) => {
        inserted = { id: `purchase-${purchases.length + 1}`, ...row };
        if (table === "premier_refill_purchases") purchases.push(inserted);
        return c;
      };
      c.single = () => Promise.resolve(answer());
      c.maybeSingle = () => Promise.resolve(inserted || table === "platform_prices" ? answer() : { data: null, error: null });
      c.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, no);
      return c;
    },
  } as unknown as SupabaseClient;
  const stripe: StripeCall = (method, path) => {
    stripeCalls.push(`${method} ${path}`);
    return Promise.resolve(
      path === "customers" ? { id: "cus_1" } : { id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" },
    );
  };
  return { admin, stripe, purchases, stripeCalls };
}

const START = { placeId: PLACE, tier: 1 as const, returnUrl: "https://mesita.ai/place/x" };

async function start(w: ReturnType<typeof world>, who: string) {
  const res = await startRefill({ admin: w.admin, user: user(who) }, START, { stripe: w.stripe, livemode: false });
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

Deno.test("mayBuyRefill: nobody owns → anyone; a live owner → only that guest", () => {
  assert(mayBuyRefill([], GUEST));
  assert(mayBuyRefill([], null));
  assert(mayBuyRefill([seat(EDITOR, "editor")], GUEST), "an editor's seat is not an owner");
  const claimed = [seat(OWNER, "owner"), seat(EDITOR, "editor")];
  assert(mayBuyRefill(claimed, OWNER));
  assert(!mayBuyRefill(claimed, GUEST));
  assert(!mayBuyRefill(claimed, EDITOR), "an editor of a claimed place is not its owner");
  assert(!mayBuyRefill(claimed, null), "signed out on a claimed place");
});

Deno.test("mayBuyRefill: a revoked or ended owner seat is no owner", () => {
  assert(mayBuyRefill([seat(OWNER, "owner", { revoked_at: "2026-12-01T00:00:00Z" })], GUEST));
  const ended = [seat(OWNER, "owner", { expires_at: "2026-01-01T00:00:00Z" })];
  assert(mayBuyRefill(ended, GUEST, Date.parse("2026-12-04T00:00:00Z")));
});

Deno.test("start: a guest who is not the owner of a claimed place gets 403 owner_only, no row, no Stripe", async () => {
  for (const who of [GUEST, EDITOR]) {
    const w = world([seat(OWNER, "owner"), seat(EDITOR, "editor")]);
    const { status, body } = await start(w, who);
    assertEquals(status, 403);
    assertEquals(body.ok, false);
    assertEquals(body.code, "owner_only");
    assertEquals(w.purchases.length, 0);
    assertEquals(w.stripeCalls, []);
  }
});

Deno.test("start: the owner of a claimed place gets a Checkout url", async () => {
  const w = world([seat(OWNER, "owner")]);
  const { status, body } = await start(w, OWNER);
  assertEquals(status, 200);
  assertEquals(body, { ok: true, url: "https://checkout.stripe.com/c/pay/cs_1" });
  assertEquals(w.purchases.length, 1);
  assertEquals(w.purchases[0].consumer_id, OWNER);
});

Deno.test("start: any guest gets a Checkout url on an unclaimed place", async () => {
  const w = world([]);
  const { status, body } = await start(w, GUEST);
  assertEquals(status, 200);
  assertEquals(body.ok, true);
  assertEquals(w.purchases.length, 1);
  assert(w.stripeCalls.includes("POST checkout/sessions"));
});

Deno.test("start: a revoked owner seat does not close the sale to others", async () => {
  const w = world([seat(OWNER, "owner", { revoked_at: "2026-12-01T00:00:00Z" })]);
  const { status, body } = await start(w, GUEST);
  assertEquals(status, 200);
  assertEquals(body.ok, true);
});

Deno.test("start: a claim that lands while the checks run refuses the sponsor", async () => {
  const seats: Seat[] = [];
  const w = world(seats, { duringCheck: () => seats.push(seat(OWNER, "owner")) });
  const { status, body } = await start(w, GUEST);
  assertEquals(status, 403);
  assertEquals(body.code, "owner_only");
  assertEquals(w.purchases.length, 0);
  assertEquals(w.stripeCalls, []);
});

Deno.test("start: strangers racing on a claimed place are all refused; the owner beside them is served", async () => {
  const w = world([seat(OWNER, "owner")]);
  const [a, b, mine] = await Promise.all([start(w, GUEST), start(w, EDITOR), start(w, OWNER)]);
  assertEquals([a.status, b.status, mine.status], [403, 403, 200]);
  assertEquals(w.purchases.map((p) => p.consumer_id), [OWNER]);
});

Deno.test("start: an owner nobody could read opens no purchase", async () => {
  const w = world([], { seatsError: "boom" });
  let threw = false;
  try {
    await start(w, GUEST);
  } catch {
    threw = true;
  }
  assert(threw, "the door's 500, not a Checkout");
  assertEquals(w.purchases.length, 0);
  assertEquals(w.stripeCalls, []);
});

type Pack = { tier: number; available: boolean; code?: string };

async function read(seats: Seat[], who: string | null) {
  const w = world(seats);
  const res = await readRefill({ admin: w.admin, user: who ? user(who) : null }, { placeId: PLACE, sessionId: null });
  return await res.json() as { ok: boolean; owner: string; packs: Pack[] };
}

Deno.test("get: a claimed place shows no pack to anyone but its owner", async () => {
  const claimed = [seat(OWNER, "owner"), seat(EDITOR, "editor")];
  for (const who of [GUEST, null]) {
    const body = await read(claimed, who);
    assertEquals(body.owner, "other");
    assertEquals(body.packs.map((p) => [p.available, p.code]), [[false, "owner_only"], [false, "owner_only"]]);
  }
  // The editor's ownership box still reads "you" (a seat here); the packs follow the buying rule.
  const editor = await read(claimed, EDITOR);
  assertEquals(editor.owner, "you");
  assertEquals(editor.packs.map((p) => p.available), [false, false]);
});

Deno.test("get: the owner, and anyone on an unclaimed place, see the packs for sale", async () => {
  const mine = await read([seat(OWNER, "owner")], OWNER);
  assertEquals(mine.owner, "you");
  assertEquals(mine.packs.map((p) => [p.available, p.code]), [[true, undefined], [true, undefined]]);
  for (const who of [GUEST, null]) {
    const body = await read([], who);
    assertEquals(body.owner, "none");
    assertEquals(body.packs.map((p) => p.available), [true, true]);
  }
});

Deno.test("start (money, MESITA-6375): prices or the place's country that cannot be read answer a retryable 503, open no row and call no Stripe", async () => {
  for (const opts of [{ prices: "error" as const }, { prices: "missing" as const }, { countryError: true }]) {
    const w = world([], opts);
    const { status, body } = await start(w, GUEST);
    assertEquals([status, body.code], [503, "prices_unavailable"], JSON.stringify(opts));
    assertEquals(body.error, "Prices could not be read. Try again in a moment.");
    assertEquals(w.purchases.length, 0);
    assertEquals(w.stripeCalls, []);
  }
});

Deno.test("get (MESITA-6375): a door that only shows prices still reads the seed when the row is missing", async () => {
  const w = world([], { prices: "missing", countryError: true });
  const res = await readRefill({ admin: w.admin, user: user(GUEST) }, { placeId: PLACE, sessionId: null });
  assertEquals(res.status, 200);
});
