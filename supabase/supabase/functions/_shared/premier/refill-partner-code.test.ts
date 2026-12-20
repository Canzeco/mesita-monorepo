// MESITA-5752 — a partner code on the one-time Premier start
// (consumer-premier-refill-start, startRefill; the Business door sells a
// subscription with no code since MESITA-7478). Against an in-memory
// database and a recording Stripe: 20% off the amount the server named,
// rounded half up (a year of Premier 9900 → 7920; the upgrade quote 49315 →
// 39452); the row stores code, list and discount; a refused code opens no
// row and no Checkout; flag off refuses a sent code (partner_codes_off,
// MESITA-5894) and opens nothing; a
// session paid at the list price for a discounted row is never settled; the
// same guest's open Checkout at another price is closed, not resumed.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { startRefill } from "./refill-checkout.ts";
import { parseRefillStart, type RefillPurchase, settleRefillPurchase } from "./premier-purchase.ts";

const PLACE = "00000000-0000-4000-8000-0000000000aa";
const OWNER = "00000000-0000-4000-8000-00000000d001";
const PARTNER = "00000000-0000-4000-8000-00000000d009";
const RETURN = "https://mesita.ai/place/x";
const PRO_ENDS = "2027-06-22T12:00:00Z";
const YEAR_ON = "2027-12-05T12:00:00Z";

type Row = Record<string, unknown> & { id: string };
type Place = { kind: "new" | "upgrade" | "renew"; level: 0 | 1 | 2 };

function codeRow(code: string, over: Partial<{ expires_at: string; deactivated_at: string | null; consumer_id: string }> = {}): Row {
  return {
    id: code,
    code,
    expires_at: over.expires_at ?? "2027-11-01T00:00:00Z",
    deactivated_at: over.deactivated_at ?? null,
    partner: { consumer_id: over.consumer_id ?? PARTNER, deactivated_at: null },
  };
}

function world(place: Place, opts: { partners: boolean; saved?: string; owner?: boolean }) {
  const tables: Record<string, Row[]> = {
    place_members: opts.owner === false ? [] : [
      { id: "m1", place_id: PLACE, consumer_id: OWNER, method: "google", role: "owner", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null },
    ],
    premier_refill_purchases: [],
    partner_codes: [
      codeRow("MESA2026"),
      codeRow("OLD2025", { expires_at: "2026-01-01T00:00:00Z" }),
      codeRow("OFF2026", { deactivated_at: "2026-11-30T00:00:00Z" }),
      codeRow("MINE2026", { consumer_id: OWNER }),
    ],
    place_partner_codes: opts.saved ? [{ id: "s1", place_id: PLACE, code: opts.saved }] : [],
  };
  const rpcs: string[] = [];
  let seq = 0;
  const admin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push(name);
      await Promise.resolve();
      if (name === "premier_refill_check") {
        const tier = args.p_tier as number;
        const kind = place.kind === "upgrade" && tier === 1 ? "renew" : place.kind;
        return {
          data: { result: "ok", kind, level: place.level, name: "Bar", already: kind === "renew", until: kind === "upgrade" ? PRO_ENDS : YEAR_ON },
          error: null,
        };
      }
      if (name === "premier_upgrade_quote") {
        return { data: { result: "ok", days_left: 200, ends_at: PRO_ENDS, amount_cents: 49315 }, error: null };
      }
      if (name === "premier_refill_settle") {
        const row = tables.premier_refill_purchases.find((r) => r.id === args.p_purchase_id)!;
        row.status = "granted";
        row.ends_at = YEAR_ON;
        return { data: { outcome: "granted", replayed: false }, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    from: (table: string) => {
      const filters: Array<(r: Row) => boolean> = [];
      let insert: Record<string, unknown> | null = null;
      let patch: Record<string, unknown> | null = null;
      let upsert: Record<string, unknown> | null = null;
      let remove = false;
      const matching = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      const run = async () => {
        await Promise.resolve();
        if (table === "app_config") {
          return { data: { feature_flags: { genesis_premier_plans: true, genesis_partners: opts.partners }, money_config: null }, error: null };
        }
        // MESITA-6375: a charge door needs the Admin › Pricing row.
        if (table === "platform_prices") return { data: { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 9900 }, premier_max_cents: { default: 99900 }, updated_at: "2026-12-08T00:00:00Z", updated_by: "migration" }, error: null };
        if (!(table in tables)) return { data: null, error: null };
        if (upsert) {
          const u = upsert;
          tables[table] = tables[table].filter((r) => r.place_id !== u.place_id);
          tables[table].push({ id: `u-${++seq}`, ...u });
          return { data: null, error: null };
        }
        if (remove) {
          const hit = new Set(matching());
          tables[table] = tables[table].filter((r) => !hit.has(r));
          return { data: null, error: null };
        }
        if (insert) {
          const row = {
            id: `pur-${++seq}`,
            status: "open",
            stripe_checkout_session_id: null,
            stripe_payment_intent_id: null,
            refusal_code: null,
            ends_at: null,
            partner_code: null,
            list_amount_cents: null,
            discount_cents: 0,
            created_at: new Date(Date.now() + seq).toISOString(),
            ...insert,
          } as Row;
          tables[table].push(row);
          return { data: { id: row.id }, error: null };
        }
        if (patch) {
          const hit = matching();
          for (const r of hit) Object.assign(r, patch);
          return { data: hit.map((r) => ({ id: r.id, status: r.status })), error: null };
        }
        return { data: matching().map((r) => ({ ...r })), count: matching().length, error: null };
      };
      const c: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "gt", "lt"]) c[m] = () => c;
      c.upsert = (row: Record<string, unknown>) => ((upsert = row), c);
      c.delete = () => ((remove = true), c);
      c.eq = (k: string, v: unknown) => (filters.push((r) => r[k] === v), c);
      c.is = (k: string, v: unknown) => (filters.push((r) => r[k] === v), c);
      c.not = (k: string, _op: string, v: unknown) => (filters.push((r) => (r[k] ?? null) !== v), c);
      c.in = (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), c);
      c.insert = (row: Record<string, unknown>) => ((insert = row), c);
      c.update = (p: Record<string, unknown>) => ((patch = p), c);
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
  const params: Array<Record<string, unknown> & { metadata: Record<string, string>; line_items: Array<{ price_data: { unit_amount: number } }> }> = [];
  const sessions: Record<string, Record<string, unknown>> = {};
  let cs = 0;
  const stripe: StripeCall = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    await Promise.resolve();
    if (path === "customers") return { id: "cus_1" };
    if (method === "POST" && path === "checkout/sessions") {
      const id = `cs_${++cs}`;
      const p = body as (typeof params)[number];
      params.push(p);
      sessions[id] = {
        id,
        url: `https://checkout.stripe.com/c/pay/${id}`,
        status: "open",
        payment_status: "unpaid",
        metadata: p.metadata,
        amount_total: p.line_items[0].price_data.unit_amount,
        currency: "usd",
        livemode: false,
      };
      return sessions[id];
    }
    const exp = path.match(/^checkout\/sessions\/(.+)\/expire$/);
    if (method === "POST" && exp) {
      const s = sessions[decodeURIComponent(exp[1])];
      if (s.status !== "open") throw new Error("not open");
      s.status = "expired";
      return s;
    }
    if (method === "GET" && path.startsWith("checkout/sessions/")) return sessions[decodeURIComponent(path.split("/")[2])] ?? {};
    return {};
  };
  return { admin, tables, rpcs, money: { stripe, livemode: false }, calls, params, sessions };
}

const google = (id: string) => ({ id, email: `${id}@gmail.com`, emailLower: `${id}@gmail.com`, phone: null }) as unknown as AuthedUser;

async function start(w: ReturnType<typeof world>, body: Record<string, unknown> = {}) {
  const parsed = parseRefillStart({ place_id: PLACE, tier: 1, return_url: RETURN, ...body });
  if (!parsed.ok) throw new Error(`bad start: ${parsed.code}`);
  const res = await startRefill({ admin: w.admin, user: google(OWNER) }, parsed.start, w.money);
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

const checkouts = (w: ReturnType<typeof world>) => w.calls.filter((c) => c === "POST checkout/sessions").length;

Deno.test("money: a year of Premier listed 9900 charges 7920 with a code; the row stores code, list 9900 and discount 1980", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true });
  const { status, body } = await start(w, { partner_code: "mesa2026" });
  assertEquals(status, 200);
  assertEquals([body.ok, body.partner_code, body.list_cents, body.discount_cents], [true, "MESA2026", 9900, 1980]);
  const [row] = w.tables.premier_refill_purchases;
  assertEquals([row.amount_cents, row.partner_code, row.list_amount_cents, row.discount_cents], [7920, "MESA2026", 9900, 1980]);
  const p = w.params[0];
  assertEquals(p.line_items[0].price_data.unit_amount, 7920, "Stripe is charged the discounted amount");
  assertEquals(p.metadata.partner_code, "MESA2026");
  assert(!("discounts" in p), "no Stripe coupon");
});

Deno.test("money: an unknown, expired or deactivated code refuses the start: no row, no Checkout; the code's not-found is code_not_found", async () => {
  for (const [typed, word] of [["NOPE2026", "code_not_found"], ["OLD2025", "expired"], ["OFF2026", "code_not_found"]] as const) {
    const w = world({ kind: "new", level: 0 }, { partners: true });
    const { status, body } = await start(w, { partner_code: typed });
    assertEquals([status, body.ok, body.code], [200, false, word], typed);
    assertEquals(w.tables.premier_refill_purchases.length, 0, typed);
    assertEquals(w.calls, [], typed);
  }
});

Deno.test("money: no code, the purchase is exactly as before; flag off, a sent code is refused and nothing opens (never the list price behind a discounted button)", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true });
  const plain = await start(w);
  assertEquals(Object.keys(plain.body).sort(), ["ok", "url"]);
  const [row] = w.tables.premier_refill_purchases;
  assertEquals([row.amount_cents, row.partner_code, row.list_amount_cents, row.discount_cents], [9900, null, null, 0]);
  assert(!("partner_code" in w.params[0].metadata));

  const off = world({ kind: "new", level: 0 }, { partners: false });
  const refused = await start(off, { partner_code: "MESA2026" });
  assertEquals([refused.body.ok, refused.body.code], [false, "partner_codes_off"]);
  assertEquals(off.tables.premier_refill_purchases.length, 0, "no row");
  assertEquals(checkouts(off), 0, "no Checkout");

  // Without the code the guest pays the list price, which Pay then shows.
  const listed = await start(off);
  assertEquals(listed.body.ok, true);
  assertEquals(off.params[0].line_items[0].price_data.unit_amount, 9900);
});

Deno.test("money: a session paid at the list price for a row that stored a discount is not settled; the discounted one is", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true });
  await start(w, { partner_code: "MESA2026" });
  const row = w.tables.premier_refill_purchases[0];
  const session = w.sessions.cs_1;
  Object.assign(session, { status: "complete", payment_status: "paid", payment_intent: "pi_1", amount_total: 9900 });
  const purchase = () => ({ ...row }) as unknown as RefillPurchase;
  assertEquals(await settleRefillPurchase(w.admin, w.money.stripe, purchase(), Date.now()), "open");
  assertEquals(w.rpcs.filter((n) => n === "premier_refill_settle").length, 0, "nothing granted");
  // A row whose list less discount is not its charge is never trusted.
  session.amount_total = 7920;
  assertEquals(await settleRefillPurchase(w.admin, w.money.stripe, { ...purchase(), discount_cents: 9000 }, Date.now()), "open");
  assertEquals(await settleRefillPurchase(w.admin, w.money.stripe, purchase(), Date.now()), "granted");
});

Deno.test("money: the guest's open Checkout at the full price is closed, not resumed, when they come back with a code", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true });
  const full = await start(w);
  assertEquals(full.body.ok, true);
  const coded = await start(w, { partner_code: "MESA2026" });
  assertEquals([coded.body.ok, coded.body.url], [true, "https://checkout.stripe.com/c/pay/cs_2"]);
  assertEquals(w.sessions.cs_1.status, "expired");
  assertEquals(w.tables.premier_refill_purchases.map((r) => [r.status, r.amount_cents]), [["expired", 9900], ["open", 7920]]);
  // The same code again resumes the discounted Checkout, with the same
  // fields the new start answered (MESITA-5893).
  const again = await start(w, { partner_code: "MESA2026" });
  assertEquals(again.body, { ...coded.body, resumed: true });
  assertEquals([again.body.partner_code, again.body.list_cents, again.body.discount_cents], ["MESA2026", 9900, 1980]);
  assertEquals(checkouts(w), 2);
});

Deno.test("money: two starts with a code at once never open two Checkouts for the place and tier", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true });
  await Promise.all([start(w, { partner_code: "MESA2026" }), start(w, { partner_code: "MESA2026" })]);
  const live = Object.values(w.sessions).filter((s) => s.status === "open");
  assert(live.length <= 1, `${live.length} live Checkouts`);
  const open = w.tables.premier_refill_purchases.filter((r) => r.status === "open");
  assert(open.length <= 1);
  for (const r of open) assertEquals(r.amount_cents, 7920);
});

Deno.test("the guest's door takes the code too (consumer-premier-refill-start parses partner_code)", async () => {
  const parsed = parseRefillStart({ place_id: PLACE, tier: 1, return_url: "https://mesita.ai/place/x", partner_code: "MESA2026" });
  assert(parsed.ok);
  assertEquals(parsed.start.partnerCode, "MESA2026");
  const w = world({ kind: "new", level: 0 }, { partners: true });
  const res = await startRefill({ admin: w.admin, user: google(OWNER) }, parsed.start, w.money);
  const body = await res.json() as Record<string, unknown>;
  assertEquals([body.ok, body.partner_code], [true, "MESA2026"]);
  assertEquals(w.tables.premier_refill_purchases[0].amount_cents, 7920);
});

// ── MESITA-6554: the place's saved code ─────────────────────────────────────

const saved = (w: ReturnType<typeof world>) => w.tables.place_partner_codes.map((r) => r.code);

Deno.test("money: the owner's start with no code applies the place's saved code by itself (Premier 9900 → 7920)", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true, saved: "MESA2026" });
  const { body } = await start(w);
  assertEquals([body.ok, body.partner_code, body.list_cents, body.discount_cents], [true, "MESA2026", 9900, 1980]);
  const [row] = w.tables.premier_refill_purchases;
  assertEquals([row.amount_cents, row.partner_code], [7920, "MESA2026"]);
  assertEquals(w.params[0].line_items[0].price_data.unit_amount, 7920);
});

Deno.test("money: a saved code is checked again at the start: expired or off is skipped at the list price the code-less screen showed", async () => {
  for (const code of ["OLD2025", "OFF2026"]) {
    const w = world({ kind: "new", level: 0 }, { partners: true, saved: code });
    const { body } = await start(w);
    assertEquals([body.ok, "partner_code" in body], [true, false], code);
    const [row] = w.tables.premier_refill_purchases;
    assertEquals([row.amount_cents, row.partner_code ?? null], [9900, null], code);
    assertEquals(w.params[0].line_items[0].price_data.unit_amount, 9900, code);
  }
});

Deno.test("money: the same dead code sent by the screen still refuses the start: no row, no Checkout", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true, saved: "OLD2025" });
  const { body } = await start(w, { partner_code: "OLD2025" });
  assertEquals([body.ok, body.code], [false, "expired"]);
  assertEquals(w.tables.premier_refill_purchases.length, 0);
  assertEquals(checkouts(w), 0);
});

Deno.test("money: a valid code the owner sends is saved for the place; a refused one is not", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true });
  await start(w, { partner_code: "mesa2026" });
  assertEquals(saved(w), ["MESA2026"]);
  const bad = world({ kind: "new", level: 0 }, { partners: true });
  await start(bad, { partner_code: "OLD2025" });
  assertEquals(saved(bad), []);
});

// ── MESITA-6698: own code allowed; first Premier purchase only ─────────────

Deno.test("money (MESITA-6698): the owner may pay with their own code (9900 → 7920)", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: true });
  const { body } = await start(w, { partner_code: "MINE2026" });
  assertEquals([body.ok, body.partner_code, body.discount_cents], [true, "MINE2026", 1980]);
  assertEquals(w.tables.premier_refill_purchases[0].amount_cents, 7920);
});

Deno.test("money (MESITA-6698): a place that already paid for Premier (on its own, or with the add, refunded too) refuses a typed code code_first_only and skips a saved one", async () => {
  const earlier: Array<[string, Row]> = [
    ["premier_refill_purchases", { id: "old", place_id: PLACE, livemode: false, status: "refunded", paid_at: "2026-01-01T00:00:00Z", amount_cents: 9900 }],
    ["place_creation_payments", { id: "add", place_id: PLACE, livemode: false, plan_tier: 1, paid_at: "2026-01-01T00:00:00Z" }],
  ];
  for (const [table, row] of earlier) {
    const w = world({ kind: "new", level: 0 }, { partners: true });
    w.tables[table] = [row];
    const { body } = await start(w, { partner_code: "MESA2026" });
    assertEquals([body.ok, body.code], [false, "code_first_only"], table);
    assertEquals(checkouts(w), 0, table);

    const s = world({ kind: "new", level: 0 }, { partners: true, saved: "MESA2026" });
    s.tables[table] = [row];
    const listed = await start(s);
    assertEquals([listed.body.ok, "partner_code" in listed.body], [true, false], table);
    assertEquals(s.params[0].line_items[0].price_data.unit_amount, 9900, table);
  }
  // Another Stripe mode's purchase does not count.
  const live = world({ kind: "new", level: 0 }, { partners: true });
  live.tables.premier_refill_purchases = [{ id: "lv", place_id: PLACE, livemode: true, status: "granted", paid_at: "2026-01-01T00:00:00Z" }];
  assertEquals((await start(live, { partner_code: "MESA2026" })).body.ok, true);
});

Deno.test("money: flag off, the saved code is never applied (the list price, as the page shows)", async () => {
  const w = world({ kind: "new", level: 0 }, { partners: false, saved: "MESA2026" });
  const { body } = await start(w);
  assertEquals([body.ok, "partner_code" in body], [true, false]);
  assertEquals(w.params[0].line_items[0].price_data.unit_amount, 9900);
});

Deno.test("money: a guest sponsoring an unowned place never gets a saved code, and never saves one", async () => {
  const parsed = parseRefillStart({ place_id: PLACE, tier: 1, return_url: "https://mesita.ai/place/x" });
  assert(parsed.ok);
  const w = world({ kind: "new", level: 0 }, { partners: true, saved: "MESA2026", owner: false });
  const res = await startRefill({ admin: w.admin, user: google(OWNER) }, parsed.start, w.money);
  const body = await res.json() as Record<string, unknown>;
  assertEquals([body.ok, "partner_code" in body], [true, false]);
  assertEquals(w.params[0].line_items[0].price_data.unit_amount, 9900);

  const typed = parseRefillStart({ place_id: PLACE, tier: 1, return_url: "https://mesita.ai/place/x", partner_code: "MESA2026" });
  assert(typed.ok);
  const v = world({ kind: "new", level: 0 }, { partners: true, owner: false });
  await startRefill({ admin: v.admin, user: google(OWNER) }, typed.start, v.money);
  assertEquals(saved(v), [], "a sponsor's code is not the place's");
});
