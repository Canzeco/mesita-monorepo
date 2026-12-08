// MESITA-5733 — the owner buys Premier from the Business Console.
// business-premier-start (startOwnerRefill) and business-premier-get
// (readPlacePremier) against an in-memory database and a recording Stripe:
// the flag, who may start (owner yes; an editor or a Google account with no
// seat 403 owner_only, no row, no Stripe), the server-quoted amount, the same
// refusals as the guest's door, and a paid Checkout settled once by the same
// settle even when two reads race.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { isPremierPageUrl, startOwnerRefill } from "./refill-checkout.ts";
import { currentPlan, readPlacePremier } from "./place-premier-read.ts";

const PLACE = "00000000-0000-4000-8000-0000000000aa";
const OWNER = "00000000-0000-4000-8000-00000000d001";
const EDITOR = "00000000-0000-4000-8000-00000000d002";
const STRANGER = "00000000-0000-4000-8000-00000000d003";
const RETURN = `https://business.mesita.ai/places/${PLACE}/premier`;
const PRO_ENDS = "2027-06-22T12:00:00Z";
const YEAR_ON = "2027-12-05T12:00:00Z";

type Row = Record<string, unknown> & { id: string };
/** The place as premier_refill_check sees it. */
type Place = { kind: "new" | "upgrade" | "renew"; level: 0 | 1 | 2; refused?: string };

function world(place: Place, opts: { flag: boolean; partners?: boolean; platform?: Record<string, unknown> }) {
  const tables: Record<string, Row[]> = {
    place_members: [
      { id: "m1", place_id: PLACE, consumer_id: OWNER, method: "google", role: "owner", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null },
      { id: "m2", place_id: PLACE, consumer_id: EDITOR, method: "google", role: "editor", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null },
    ],
    premier_refill_purchases: [],
    place_manual_premier: [],
  };
  const rpcs: string[] = [];
  const applied = new Set<string>();
  let seq = 0;
  const admin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push(name);
      await Promise.resolve();
      if (name === "premier_refill_check") {
        const tier = args.p_tier as number;
        const refused = place.refused && (tier === 1 || place.refused !== "downgrade");
        // On a Pro place, Pro again is the renewal; Max is the upgrade.
        const kind = place.kind === "upgrade" && tier === 1 ? "renew" : place.kind;
        return {
          data: {
            result: refused ? "refused" : "ok",
            ...(refused ? { code: place.refused } : {}),
            kind,
            level: place.level,
            name: "Bar",
            already: kind === "renew",
            until: kind === "upgrade" ? PRO_ENDS : YEAR_ON,
          },
          error: null,
        };
      }
      if (name === "premier_upgrade_quote") {
        return { data: { result: "ok", days_left: 200, ends_at: PRO_ENDS, amount_cents: 49315 }, error: null };
      }
      if (name === "premier_refill_settle") {
        const row = tables.premier_refill_purchases.find((r) => r.id === args.p_purchase_id)!;
        if (row.status === "granted") return { data: { outcome: "granted", replayed: true }, error: null };
        const key = `purchase:${row.id}`;
        const replayed = applied.has(key);
        applied.add(key);
        row.status = "granted";
        row.ends_at = row.kind === "upgrade" ? PRO_ENDS : YEAR_ON;
        if (!replayed) {
          tables.place_manual_premier.push({ id: `d${row.id}`, place_id: PLACE, tier: row.tier, starts_at: new Date().toISOString(), ends_at: row.ends_at, source: "purchase", granted_by: null });
        }
        return { data: { outcome: "granted", replayed }, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    from: (table: string) => {
      const filters: Array<(r: Row) => boolean> = [];
      let insert: Record<string, unknown> | null = null;
      let patch: Record<string, unknown> | null = null;
      const matching = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      const run = async () => {
        await Promise.resolve();
        if (table === "app_config") return { data: { feature_flags: { genesis_premier_plans: opts.flag, genesis_partners: opts.partners === true }, money_config: null }, error: null };
        if (table === "places") return { data: { id: PLACE, name: "Bar", state: "listed", boost_tier: place.level }, error: null };
        // MESITA-6375: a charge door needs the Admin › Pricing row.
        if (table === "platform_prices") return { data: opts.platform ?? { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 9900 }, premier_max_cents: { default: 99900 }, updated_at: "2026-12-08T00:00:00Z", updated_by: "migration" }, error: null };
        if (!(table in tables)) return { data: null, error: null };
        if (insert) {
          const row = { id: `pur-${++seq}`, status: "open", stripe_checkout_session_id: null, stripe_payment_intent_id: null, refusal_code: null, ends_at: null, created_at: new Date(Date.now() + seq).toISOString(), ...insert } as Row;
          tables[table].push(row);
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
      for (const m of ["select", "order", "limit", "gt", "lt", "upsert"]) c[m] = () => c;
      c.eq = (k: string, v: unknown) => (filters.push((r) => r[k] === v), c);
      c.is = (k: string, v: unknown) => (filters.push((r) => r[k] === v), c);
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
    if (method === "GET" && path.startsWith("checkout/sessions/")) return sessions[decodeURIComponent(path.split("/")[2])] ?? {};
    return {};
  };
  const money = { stripe, livemode: false };
  return { admin, tables, rpcs, applied, stripe, money, calls, params, sessions };
}

const google = (id: string) => ({ id, email: `${id}@gmail.com`, emailLower: `${id}@gmail.com`, phone: null }) as unknown as AuthedUser;

async function start(w: ReturnType<typeof world>, who: string, body: Record<string, unknown> = {}) {
  const res = await startOwnerRefill({ admin: w.admin, user: google(who) }, { place_id: PLACE, tier: 1, return_url: RETURN, ...body }, w.money);
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

async function read(w: ReturnType<typeof world>, who: string, role: "owner" | "editor", sessionId: string | null = null) {
  const res = await readPlacePremier(w.admin, PLACE, role, { user: google(who), sessionId, money: w.money });
  return await res.json() as Record<string, unknown> & { packs?: Array<Record<string, unknown>> };
}

// ── The flag ──────────────────────────────────────────────────────────────

Deno.test("flag off: start answers 404 not_available with no row and no Stripe; the read adds only the read-only catalog (MESITA-6246)", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: false });
  const res = await start(w, OWNER);
  assertEquals([res.status, res.body.code], [404, "not_available"]);
  assertEquals(w.tables.premier_refill_purchases.length, 0);
  assertEquals(w.calls, []);
  const body = await read(w, OWNER, "owner");
  assertEquals(Object.keys(body).sort(), ["ads", "catalog", "level", "ok", "role", "upgrades"]);
  // MESITA-6405: the catalog's prices are one in every country: no country read.
  assertEquals(w.rpcs, [], "no check, no quote, no settle with the flag off");
});

// ── Who may start ─────────────────────────────────────────────────────────

Deno.test("flag on: the owner gets a Checkout on Mesita's account for the server's amount; the row is the owner's", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  const { status, body } = await start(w, OWNER, { tier: 2 });
  assertEquals(status, 200);
  assertEquals(body.url, "https://checkout.stripe.com/c/pay/cs_1");
  const [row] = w.tables.premier_refill_purchases;
  assertEquals([row.consumer_id, row.tier, row.amount_cents, row.kind], [OWNER, 2, 99900, "new"]);
  const p = w.params[0] as Record<string, unknown> & { line_items: Array<{ price_data: { unit_amount: number } }>; success_url: string };
  assertEquals(p.line_items[0].price_data.unit_amount, 99900);
  assertEquals(p.success_url, `${RETURN}?refill={CHECKOUT_SESSION_ID}`);
});

Deno.test("money (MESITA-6405): the Premier checkout charges the one default price; a country entry left in an older row is never charged", async () => {
  const platform = { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 10000, MX: 4900 }, premier_max_cents: { default: 100000, MX: 49900 }, updated_at: "t", updated_by: "x" };
  for (const tier of [1, 2] as const) {
    const w = world({ kind: "new", level: 0 }, { flag: true, platform });
    const { status } = await start(w, OWNER, { tier });
    assertEquals(status, 200);
    const [row] = w.tables.premier_refill_purchases;
    const p = w.params[0] as { line_items: Array<{ price_data: { unit_amount: number } }> };
    const want = tier === 1 ? 10000 : 100000;
    assertEquals([row.amount_cents, p.line_items[0].price_data.unit_amount], [want, want], `tier ${tier}`);
    assertEquals(w.rpcs.includes("place_country"), false, "no country is read to price it");
  }
});

Deno.test("flag on: an editor and a Google account with no seat get 403 owner_only, no row, no Stripe", async () => {
  for (const who of [EDITOR, STRANGER]) {
    const w = world({ kind: "new", level: 0 }, { flag: true });
    const { status, body } = await start(w, who);
    assertEquals([status, body.code], [403, "owner_only"], who);
    assertEquals(w.tables.premier_refill_purchases.length, 0);
    assertEquals(w.calls, []);
  }
});

Deno.test("flag on: a return address other than the place's Premier page is refused before any read", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  for (const url of ["https://evil.example/places/x/premier", "https://mesita.ai/place/x", `https://business.mesita.ai/places/${OWNER}/premier`]) {
    const { status, body } = await start(w, OWNER, { return_url: url });
    assertEquals([status, body.code], [400, "return_url_invalid"], url);
  }
  assertEquals(w.calls, []);
  assert(isPremierPageUrl(`${RETURN}/`, PLACE));
});

// ── The same refusals as the guest's door ────────────────────────────────

Deno.test("flag on: Pro for a Max place is refused downgrade; a full queue cap_reached; no row, no Stripe", async () => {
  for (const [place, tier, code] of [[{ kind: "renew", level: 2, refused: "downgrade" }, 1, "downgrade"], [{ kind: "renew", level: 1, refused: "cap_reached" }, 1, "cap_reached"]] as const) {
    const w = world(place, { flag: true });
    const { status, body } = await start(w, OWNER, { tier });
    assertEquals([status, body.ok, body.code], [200, false, code]);
    assertEquals(w.tables.premier_refill_purchases.length, 0);
    assertEquals(w.calls, []);
  }
});

Deno.test("flag on: Pro to Max is the upgrade for the difference, the end date unchanged", async () => {
  const w = world({ kind: "upgrade", level: 1 }, { flag: true });
  const { body } = await start(w, OWNER, { tier: 2 });
  assertEquals(body.ok, true);
  const [row] = w.tables.premier_refill_purchases;
  assertEquals([row.kind, row.amount_cents, row.days], ["upgrade", 49315, 200]);
});

// ── The read: the quote and the settle ───────────────────────────────────

Deno.test("read, flag on: the owner sees both plans with kind, amount and end date; an editor sees them refused owner_only", async () => {
  const w = world({ kind: "upgrade", level: 1 }, { flag: true });
  w.tables.place_manual_premier.push({ id: "d0", place_id: PLACE, tier: 1, starts_at: "2026-06-22T12:00:00Z", ends_at: PRO_ENDS, source: "admin", granted_by: null });
  const mine = await read(w, OWNER, "owner");
  assertEquals(mine.plans, true);
  assertEquals(mine.plan, { tier: 1, ends_at: PRO_ENDS });
  assertEquals(mine.packs!.map((p) => [p.tier, p.kind, p.price_cents, p.currency, p.ends_at, p.available]), [
    [1, "renew", 9900, "usd", YEAR_ON, true],
    [2, "upgrade", 49315, "usd", PRO_ENDS, true],
  ]);
  assert(mine.no_refund && typeof (mine.no_refund as { en: unknown }).en === "string");
  const editor = await read(w, EDITOR, "editor");
  assertEquals(editor.packs!.map((p) => [p.available, p.code]), [[false, "owner_only"], [false, "owner_only"]]);
});

Deno.test("money: with partner codes on, the read says so and each plan's price with a code is 10% off, rounded half up (Pro 9900 to 8910)", async () => {
  const off = await read(world({ kind: "upgrade", level: 1 }, { flag: true }), OWNER, "owner");
  assertEquals(off.partner_codes, false);
  assertEquals(off.packs!.map((p) => p.with_code_cents), [undefined, undefined]);
  const on = await read(world({ kind: "upgrade", level: 1 }, { flag: true, partners: true }), OWNER, "owner");
  assertEquals(on.partner_codes, true);
  assertEquals(on.packs!.map((p) => [p.price_cents, p.with_code_cents]), [[9900, 8910], [49315, 44383]]);
});

Deno.test("money: a paid owner Checkout settles through the one settle and grants once, even when two reads race", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  const { body } = await start(w, OWNER, { tier: 1 });
  assertEquals(body.ok, true);
  const session = w.sessions.cs_1;
  Object.assign(session, { status: "complete", payment_status: "paid", payment_intent: "pi_1" });

  const [a, b] = await Promise.all([read(w, OWNER, "owner", "cs_1"), read(w, OWNER, "owner", "cs_1")]);
  for (const r of [a, b]) assertEquals((r.purchase as { status: string }).status, "granted");
  assertEquals(w.tables.place_manual_premier.length, 1, "the days were written once");
  assertEquals(w.tables.premier_refill_purchases[0].status, "granted");
  // A third read settles nothing more.
  const settles = w.rpcs.filter((n) => n === "premier_refill_settle").length;
  await read(w, OWNER, "owner", "cs_1");
  assertEquals(w.rpcs.filter((n) => n === "premier_refill_settle").length, settles);
});

Deno.test("read (MESITA-5893): the owner's purchase reads owner, a guest's guest, Mesita's mesita", async () => {
  const w = world({ kind: "upgrade", level: 1 }, { flag: true });
  const run = (id: string, source: string, by: string | null) => ({ id, place_id: PLACE, tier: 1, starts_at: "2026-06-22T12:00:00Z", ends_at: PRO_ENDS, source, granted_by: by });
  w.tables.place_manual_premier.push(run("d1", "purchase", OWNER), run("d2", "purchase", STRANGER), run("d3", "admin", "probe@mesita.ai"));
  const body = await read(w, OWNER, "owner");
  assertEquals((body.upgrades as Array<{ origin: string }>).map((u) => u.origin), ["owner", "guest", "mesita"]);
});

Deno.test("read (MESITA-5893): while another guest's Checkout for the place is open, no plan is offered: in_progress", async () => {
  const w = world({ kind: "upgrade", level: 1 }, { flag: true });
  w.tables.premier_refill_purchases.push({
    id: "pur-x", consumer_id: STRANGER, place_id: PLACE, tier: 2, livemode: false, status: "open",
    stripe_checkout_session_id: "cs_x", created_at: new Date().toISOString(), amount_cents: 49315, currency: "usd",
  });
  const mine = await read(w, OWNER, "owner");
  assertEquals(mine.packs!.map((p) => [p.available, p.code]), [[false, "in_progress"], [false, "in_progress"]]);
  // Its Checkout's lifetime over, the row no longer blocks the page.
  w.tables.premier_refill_purchases[0].created_at = new Date(Date.now() - 40 * 60_000).toISOString();
  const later = await read(w, OWNER, "owner");
  assertEquals(later.packs!.map((p) => p.available), [true, true]);
});

Deno.test("currentPlan: the running tier's end, queued renewals counted; nothing at level 0", () => {
  const now = Date.parse("2026-12-05T00:00:00Z");
  const days = [
    { tier: 1, starts_at: "2026-01-01T00:00:00Z", ends_at: "2027-01-01T00:00:00Z" },
    { tier: 1, starts_at: "2027-01-01T00:00:00Z", ends_at: "2028-01-01T00:00:00Z" },
    { tier: 2, starts_at: "2026-01-01T00:00:00Z", ends_at: "2026-12-31T00:00:00Z" },
  ];
  assertEquals(currentPlan(1, days, now), { tier: 1, ends_at: "2028-01-01T00:00:00Z" });
  assertEquals(currentPlan(2, days, now), { tier: 2, ends_at: "2026-12-31T00:00:00Z" });
  assertEquals(currentPlan(0, days, now), null);
  assertEquals(currentPlan(1, [], now), null);
});
