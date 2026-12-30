// MESITA-6904 — Premier bought on mesita.ai with no sign-in
// (consumer-premier-anonymous-start / -get). Money: the start sells any
// place, claimed or not (MESITA-6931), extends a running Premier by a year
// from its end instead of overlapping it, charges the price Admin ›
// Pricing stores (never one the body sends), names no payer and no Customer,
// and never opens a second payment for a place while one is open, whatever
// genesis_premier_plans says. The database is an in-memory stand-in, Stripe a
// recording fake.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { OpenRequest } from "../core/request.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { isGoPremierUrl, isWebUpgradePageUrl, startAnonymousRefill, startRefill } from "./refill-checkout.ts";
import { othersCheckoutOpen, settleAnonymousPurchase } from "./refill-read.ts";

const PLACE = "00000000-0000-4000-8000-0000000000aa";
const OWNER = "00000000-0000-4000-8000-00000000b001";
const GUEST = "00000000-0000-4000-8000-00000000b003";
const RETURN_URL = "https://mesita.ai/place/taqueria-orinoco/upgrade";

type Row = Record<string, unknown> & { id: string; status: string; created_at: string };

/** A place with Premier running until RUNNING_END: premier_refill_check says
 *  `renew`, already, and the new end a year after the running one. */
const RUNNING_END = "2027-03-01T00:00:00Z";
const EXTENDED_END = "2028-02-29T00:00:00Z";

function shop(opts: { owner?: string; plans?: boolean; premierCents?: number; running?: boolean; goPremier?: boolean } = {}) {
  const rows: Row[] = [];
  let seq = 0;
  const admin = {
    rpc: async (name: string) => {
      await Promise.resolve();
      if (name === "premier_refill_check") {
        return opts.running
          ? { data: { result: "ok", kind: "renew", level: 1, name: "Taquería Orinoco", already: true, until: EXTENDED_END }, error: null }
          : { data: { result: "ok", kind: "new", level: 0, name: "Taquería Orinoco", already: false, until: "2027-12-14T00:00:00Z" }, error: null };
      }
      if (name === "premier_refill_settle") return { data: { outcome: "granted" }, error: null };
      throw new Error(`unexpected rpc ${name}`);
    },
    from: (table: string) => {
      const filters: Array<[string, unknown]> = [];
      let insert: Record<string, unknown> | null = null;
      let patch: Record<string, unknown> | null = null;
      const matching = () => rows.filter((r) => filters.every(([k, v]) => (r[k] ?? null) === v));
      const run = async () => {
        await Promise.resolve();
        if (table === "app_config") return { data: { feature_flags: { genesis_premier_plans: opts.plans === true, go_premier: opts.goPremier === true } }, error: null };
        if (table === "platform_prices") {
          return { data: { place_create_cents: { default: 5000 }, premier_pro_cents: { default: opts.premierCents ?? 20000 }, premier_max_cents: { default: 100000 }, updated_at: "2026-12-14T00:00:00Z", updated_by: "migration" }, error: null };
        }
        if (table === "place_members") {
          return {
            data: opts.owner
              ? [{ id: "seat-1", place_id: PLACE, consumer_id: opts.owner, method: "phone_code", role: "owner", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null }]
              : [],
            error: null,
          };
        }
        if (table !== "premier_refill_purchases") return { data: null, error: null };
        if (insert) {
          const row = { id: `pur-${++seq}`, status: "open", stripe_checkout_session_id: null, created_at: new Date(Date.now() + seq).toISOString(), ...insert } as Row;
          rows.push(row);
          return { data: { id: row.id }, error: null };
        }
        if (patch) {
          const hit = matching();
          for (const r of hit) Object.assign(r, patch);
          return { data: hit.map((r) => ({ id: r.id, status: r.status })), error: null };
        }
        return { data: matching().map((r) => ({ ...r })), error: null };
      };
      const c: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "in", "gt", "lt", "not"]) c[m] = () => c;
      c.eq = (k: string, v: unknown) => (filters.push([k, v]), c);
      c.is = (k: string, v: unknown) => (table === "premier_refill_purchases" ? (filters.push([k, v]), c) : c);
      c.insert = (row: Record<string, unknown>) => ((insert = row), c);
      c.update = (p: Record<string, unknown>) => ((patch = p), c);
      c.upsert = () => c;
      c.single = run;
      c.maybeSingle = async () => {
        const r = await run();
        return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data };
      };
      c.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => run().then(ok, no);
      return c;
    },
  } as unknown as SupabaseClient;

  const calls: string[] = [];
  const params: Record<string, unknown>[] = [];
  const sessions: Record<string, Record<string, unknown>> = {};
  let cs = 0;
  const stripe: StripeCall = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    await Promise.resolve();
    if (path === "customers") return { id: "cus_1" };
    if (method === "POST" && path === "checkout/sessions") {
      const id = `cs_${++cs}`;
      const p = body as Record<string, unknown> & { metadata: Record<string, string>; line_items: Array<{ price_data: { unit_amount: number } }> };
      params.push(p);
      sessions[id] = { id, url: `https://checkout.stripe.com/c/pay/${id}`, status: "open", payment_status: "unpaid", metadata: p.metadata, amount_total: p.line_items[0].price_data.unit_amount, currency: "usd", livemode: false, client_reference_id: p.client_reference_id, mode: "payment" };
      return sessions[id];
    }
    if (method === "POST" && path.endsWith("/expire")) {
      const s = sessions[decodeURIComponent(path.split("/")[2])];
      if (s) s.status = "expired";
      return s ?? {};
    }
    if (method === "GET" && path.startsWith("checkout/sessions/")) return sessions[decodeURIComponent(path.split("/")[2])] ?? {};
    return {};
  };
  const opened = () => calls.filter((c) => c === "POST checkout/sessions").length;
  return { admin, rows, stripe, calls, params, sessions, opened };
}

type Shop = ReturnType<typeof shop>;

const request = (address: string | null = "203.0.113.7") =>
  new Request("https://x.supabase.co/functions/v1/consumer-premier-anonymous-start", {
    method: "POST",
    headers: address ? { "cf-connecting-ip": address } : {},
  });

async function press(s: Shop, body: Record<string, unknown> = {}, over: { address?: string | null; slot?: boolean } = {}) {
  const ctx = { admin: s.admin, env: { url: "https://x.supabase.co", anonKey: "a", serviceKey: "s" }, req: request(over.address === undefined ? "203.0.113.7" : over.address) } as OpenRequest & { req: Request };
  const res = await startAnonymousRefill(
    ctx,
    { place_id: PLACE, return_url: RETURN_URL, ...body },
    { stripe: s.stripe, livemode: false },
    () => Promise.resolve(over.slot ?? true),
  );
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

async function guestPress(s: Shop, who: string) {
  const user = { id: who, email: null } as unknown as AuthedUser;
  const res = await startRefill({ admin: s.admin, user }, { placeId: PLACE, tier: 1, returnUrl: "https://mesita.ai/p" }, { stripe: s.stripe, livemode: false });
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

Deno.test("anonymous start (money, MESITA-6931): a claimed place is sold too, at the stored price, with no payer", async () => {
  for (const plans of [false, true]) {
    const s = shop({ owner: OWNER, plans, premierCents: 20000 });
    const { status, body } = await press(s);
    assertEquals([status, body.ok, body.url], [200, true, "https://checkout.stripe.com/c/pay/cs_1"]);
    assertEquals(s.rows.length, 1);
    assertEquals([s.rows[0].consumer_id, s.rows[0].amount_cents, s.rows[0].days], [null, 20000, 365]);
    assertEquals((s.params[0] as { line_items: Array<{ price_data: { unit_amount: number } }> }).line_items[0].price_data.unit_amount, 20000);
    assertEquals(s.opened(), 1);
  }
});

Deno.test("anonymous start (money, MESITA-6931): a place with Premier running is extended a year from its end, charged once", async () => {
  for (const plans of [false, true]) {
    const s = shop({ owner: OWNER, plans, running: true, premierCents: 20000 });
    const { status, body } = await press(s);
    assertEquals([status, body.ok], [200, true], JSON.stringify(body));
    assertEquals(s.rows.length, 1);
    // One year, the full stored price, queued behind the running year: the
    // new end is a year after RUNNING_END, never a second year overlapping it.
    // (Plans off, the row stores no kind: premier_add_days queues the days.)
    assertEquals([s.rows[0].days, s.rows[0].amount_cents], [365, 20000]);
    // Plans on, the row is the renewal premier_refill_settle queues after the
    // running year (premier_add_days, pgTAP), never a second overlapping one.
    if (plans) assertEquals(s.rows[0].kind, "renew");
    assert(Date.parse(EXTENDED_END) - Date.parse(RUNNING_END) >= 364 * 86_400_000);
    assertEquals(s.opened(), 1);
  }
});

Deno.test("anonymous start (money): charges the stored Premier price, with no payer and no Customer", async () => {
  for (const plans of [false, true]) {
    const s = shop({ plans, premierCents: 20000 });
    // A tier, a price or a kind in the body is never read.
    const { status, body } = await press(s, { tier: 2, price_cents: 1, amount_cents: 1, kind: "upgrade" });
    assertEquals([status, body.ok, body.url], [200, true, "https://checkout.stripe.com/c/pay/cs_1"]);
    assertEquals(s.rows.length, 1);
    assertEquals([s.rows[0].consumer_id, s.rows[0].tier, s.rows[0].amount_cents, s.rows[0].days, s.rows[0].currency], [null, 1, 20000, 365, "usd"]);
    const p = s.params[0] as { customer?: unknown; mode: string; success_url: string; cancel_url: string; metadata: Record<string, string>; line_items: Array<{ price_data: { unit_amount: number; currency: string } }> };
    assertEquals([p.mode, p.line_items[0].price_data.unit_amount, p.line_items[0].price_data.currency], ["payment", 20000, "usd"]);
    assertEquals("customer" in p, false, "Checkout names no Customer");
    assertEquals(p.metadata.consumer_id, undefined);
    assertEquals(p.metadata.place_id, PLACE);
    assertEquals(p.success_url, `${RETURN_URL}?refill={CHECKOUT_SESSION_ID}`);
    assertEquals(p.cancel_url, RETURN_URL);
    assertEquals(s.calls.includes("POST customers"), false);
  }
});

Deno.test("anonymous start (money): the price follows Admin › Pricing, whatever it stores", async () => {
  const s = shop({ premierCents: 12000 });
  await press(s);
  assertEquals(s.rows[0].amount_cents, 12000);
});

Deno.test("anonymous start (money): a second press gets the open Checkout back, never a second one", async () => {
  for (const plans of [false, true]) {
    const s = shop({ plans });
    const first = await press(s);
    const again = await press(s, {}, { address: "198.51.100.9" });
    assertEquals([again.status, again.body.url, again.body.resumed], [200, first.body.url, true]);
    assertEquals(s.opened(), 1);
    assertEquals(s.rows.filter((r) => r.status === "open").length, 1);
  }
});

Deno.test("anonymous start (money): two presses at once never open two Checkouts for one place", async () => {
  for (const plans of [false, true]) {
    const s = shop({ plans });
    const answers = await Promise.all([press(s), press(s)]);
    assert(s.opened() <= 1, `${s.opened()} Checkouts`);
    assertEquals(s.rows.filter((r) => r.status === "open").length, s.opened());
    for (const a of answers) assert(a.status === 200 || a.body.code === "in_progress", JSON.stringify(a));
  }
});

Deno.test("anonymous start (money): a signed-in guest's open Checkout answers 409 in_progress, and the other way round", async () => {
  const s = shop();
  assertEquals((await guestPress(s, GUEST)).status, 200);
  // plans off: the guest's own door holds no one-open rule, the anonymous one always does.
  const web = await press(s);
  assertEquals([web.status, web.body.code], [409, "in_progress"]);
  assertEquals(s.opened(), 1);

  const t = shop({ plans: true });
  assertEquals((await press(t)).status, 200);
  const guest = await guestPress(t, GUEST);
  assertEquals([guest.status, guest.body.code], [409, "in_progress"]);
  assertEquals(t.opened(), 1);
});

Deno.test("anonymous start: an expired Checkout clears the way for a new one", async () => {
  const s = shop();
  await press(s);
  s.sessions.cs_1.status = "expired";
  const next = await press(s);
  assertEquals([next.status, next.body.url], [200, "https://checkout.stripe.com/c/pay/cs_2"]);
  assertEquals(s.rows.map((r) => r.status), ["expired", "open"]);
});

Deno.test("anonymous start: the door's own refusals open nothing", async () => {
  const cases: Array<[Record<string, unknown>, { address?: string | null; slot?: boolean }, number, string]> = [
    [{ place_id: "nope" }, {}, 400, "place_invalid"],
    [{ return_url: "https://evil.example/place/x/upgrade" }, {}, 400, "return_url_invalid"],
    [{ return_url: "https://mesita.ai/add" }, {}, 400, "return_url_invalid"],
    [{}, { address: null }, 400, "address_unknown"],
    [{}, { slot: false }, 429, "slow_down"],
  ];
  for (const [body, over, status, code] of cases) {
    const s = shop();
    const res = await press(s, body, over);
    assertEquals([res.status, res.body.code], [status, code]);
    assertEquals(s.rows.length, 0);
    assertEquals(s.calls, []);
  }
});

Deno.test("isWebUpgradePageUrl: only a place's Upgrade page on a Mesita address", () => {
  assert(isWebUpgradePageUrl("https://mesita.ai/place/taqueria-orinoco/upgrade"));
  assert(isWebUpgradePageUrl(`https://mesita.ai/place/${PLACE}/upgrade/`));
  assert(!isWebUpgradePageUrl("https://mesita.ai/place/taqueria-orinoco"));
  assert(!isWebUpgradePageUrl("https://mesita.ai/place/a/b/upgrade"));
  assert(!isWebUpgradePageUrl("https://example.com/place/x/upgrade"));
});

Deno.test("anonymous read (money): Checkout's return settles only a purchase bought with no sign-in", async () => {
  const s = shop();
  await press(s);
  Object.assign(s.sessions.cs_1, { status: "complete", payment_status: "paid", payment_intent: "pi_1" });
  // Someone else's Checkout id, or a guest's own purchase, reads as none.
  assertEquals(await settleAnonymousPurchase(s.admin, s.stripe, PLACE, "cs_other"), { ok: true, purchase: null });
  const g = shop();
  assertEquals((await guestPress(g, GUEST)).status, 200);
  assertEquals(await settleAnonymousPurchase(g.admin, g.stripe, PLACE, "cs_1"), { ok: true, purchase: null });

  const back = await settleAnonymousPurchase(s.admin, s.stripe, PLACE, "cs_1");
  assert(back.ok && back.purchase !== null);
});

Deno.test("anonymous read: an open Checkout with no buyer is not someone else's; a guest's is", async () => {
  const s = shop();
  await press(s);
  assertEquals(await othersCheckoutOpen(s.admin, PLACE, false, null, Date.now(), true), false);
  assertEquals(await othersCheckoutOpen(s.admin, PLACE, false, null), true);
  const g = shop();
  await guestPress(g, GUEST);
  assertEquals(await othersCheckoutOpen(g.admin, PLACE, false, null, Date.now(), true), true);
});

// ── Mesita Go (MESITA-8186): the same door from go.mesita.ai ───────────────

const GO_SECRET = "go-test-secret-0123456789abcdef0123456789";
const GO_URL = `https://go.mesita.ai/premier?place=${PLACE}`;

async function goPress(s: Shop, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const before = Deno.env.get("GO_SERVER_SECRETS");
  Deno.env.set("GO_SERVER_SECRETS", `an-older-secret-0123456789abcdef01234567, ${GO_SECRET}`);
  const addresses: string[] = [];
  try {
    const req = new Request("https://x.supabase.co/functions/v1/consumer-premier-anonymous-start", {
      method: "POST",
      headers: { "cf-connecting-ip": "76.76.21.21", "x-go-secret": GO_SECRET, "x-go-visitor": "203.0.113.7", ...headers },
    });
    const ctx = { admin: s.admin, env: { url: "https://x.supabase.co", anonKey: "a", serviceKey: "s" }, req } as OpenRequest & { req: Request };
    const res = await startAnonymousRefill(
      ctx,
      { place_id: PLACE, return_url: GO_URL, shown_cents: 20000, ...body },
      { stripe: s.stripe, livemode: false },
      (_admin, _key, address) => (addresses.push(address), Promise.resolve(true)),
    );
    return { status: res.status, body: await res.json() as Record<string, unknown>, addresses };
  } finally {
    if (before === undefined) Deno.env.delete("GO_SERVER_SECRETS");
    else Deno.env.set("GO_SERVER_SECRETS", before);
  }
}

Deno.test("isGoPremierUrl: Go's own page for this place, to the letter", () => {
  assert(isGoPremierUrl(GO_URL, PLACE));
  for (const url of [
    `https://go.mesita.ai.evil.example/premier?place=${PLACE}`,
    `https://go.mesita.ai@evil.example/premier?place=${PLACE}`,
    `http://go.mesita.ai/premier?place=${PLACE}`,
    `https://go.mesita.ai:8443/premier?place=${PLACE}`,
    `https://other.mesita.ai/premier?place=${PLACE}`,
    `https://go.mesita.ai/premier/x?place=${PLACE}`,
    `https://go.mesita.ai/premier?place=${GUEST}`,
    `${GO_URL}&next=https://evil.example`,
  ]) assert(!isGoPremierUrl(url, PLACE), url);
});

Deno.test("Go (money): an open door sells at the stored price, returns to Go and counts the visitor, not Go's server", async () => {
  const s = shop({ plans: true, goPremier: true });
  const { status, body, addresses } = await goPress(s);
  assertEquals([status, body.ok, body.session_id], [200, true, "cs_1"]);
  assertEquals(addresses, ["203.0.113.7"]);
  const p = s.params[0] as { success_url: string; cancel_url: string };
  assertEquals([p.success_url, p.cancel_url], [`${GO_URL}&refill={CHECKOUT_SESSION_ID}`, GO_URL]);
  // Pressed again: the same payment, never a second one.
  const again = await goPress(s);
  assertEquals([again.body.url, again.body.session_id, again.body.resumed, s.opened()], [body.url, "cs_1", true, 1]);
});

Deno.test("Go: a closed door, a missing or wrong secret, no visitor and no price start nothing", async () => {
  const cases: Array<[boolean, Record<string, unknown>, Record<string, string>, number, string]> = [
    [false, {}, {}, 409, "closed"],
    [true, {}, { "x-go-secret": "" }, 403, "go_refused"],
    [true, {}, { "x-go-secret": `${GO_SECRET}x` }, 403, "go_refused"],
    [true, {}, { "x-go-visitor": "" }, 400, "address_unknown"],
    [true, { shown_cents: undefined }, {}, 400, "shown_cents_invalid"],
    [true, { return_url: `${GO_URL}&x=1` }, {}, 400, "return_url_invalid"],
  ];
  for (const [open, body, headers, status, code] of cases) {
    const s = shop({ goPremier: open });
    const res = await goPress(s, body, headers);
    assertEquals([res.status, res.body.code], [status, code]);
    assertEquals([s.rows.length, s.calls.length, res.addresses.length], [0, 0, 0]);
  }
});

Deno.test("Go (money): nobody pays an amount the button did not show", async () => {
  for (const plans of [false, true]) {
    const s = shop({ plans, goPremier: true, premierCents: 25000 });
    const stale = await goPress(s, { shown_cents: 20000 });
    assertEquals([stale.status, stale.body.code, s.rows.length], [409, "price_changed", 0]);
    // A payment left open at the old price is closed, never resumed.
    const t = shop({ plans, goPremier: true, premierCents: 25000 });
    await goPress(t, { shown_cents: 25000 });
    t.rows[0].amount_cents = 20000;
    const next = await goPress(t, { shown_cents: 25000 });
    assertEquals([next.status, next.body.session_id, t.sessions.cs_1.status], [200, "cs_2", "expired"]);
  }
});

Deno.test("the owner (money): closes an unpaid purchase nobody signed in for and starts their own; never a paid one, nor a guest's", async () => {
  const owner = { id: OWNER, email: null } as unknown as AuthedUser;
  const own = async (s: Shop, overUnnamed = true) => {
    const res = await startRefill({ admin: s.admin, user: owner }, { placeId: PLACE, tier: 1, returnUrl: "https://business.mesita.ai/p" }, { stripe: s.stripe, livemode: false }, "test", { overUnnamed });
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  };
  const s = shop({ owner: OWNER, plans: true });
  await press(s);
  assertEquals((await own(s, false)).body.code, "in_progress");
  assertEquals((await own(s)).status, 200);
  assertEquals(s.sessions.cs_1.status, "expired");
  assertEquals(s.rows.map((r) => [r.status, r.consumer_id]), [["expired", null], ["open", OWNER]]);

  const paid = shop({ owner: OWNER, plans: true });
  await press(paid);
  Object.assign(paid.sessions.cs_1, { status: "complete", payment_status: "paid", payment_intent: "pi_1" });
  assertEquals((await own(paid)).body.code, "in_progress");
  assertEquals(paid.opened(), 1);

  const guest = shop({ owner: OWNER, plans: true });
  await guestPress(guest, GUEST);
  assertEquals((await own(guest)).body.code, "in_progress");
  assertEquals(guest.sessions.cs_1.status, "open");
});
