// MESITA-5733, MESITA-7478 — the owner buys Premier from Mesita Business,
// as a yearly Stripe subscription. business-premier-start
// (startOwnerSubscription), business-premier-renewal (setOwnerRenewal) and
// business-premier-get (readPlacePremier) against an in-memory database and
// a recording Stripe: the flag, who may start or cancel (the owner whose card
// pays; an editor or a Google account with no seat 403 owner_only, no row,
// no Stripe), the server-quoted yearly amount, a paid invoice adding its
// year once however many readers race, a trial's US$0 invoice adding
// nothing, renewal stopped when the payer no longer owns the place, and the
// guest's one-time door refused while the place renews by itself.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { isPremierPageUrl, startRefill } from "./refill-checkout.ts";
import { currentPlan, readPlacePremier } from "./place-premier-read.ts";
import { parseRefillStart } from "./premier-purchase.ts";
import { firstChargeAt, invoiceDays, setOwnerRenewal, startOwnerSubscription, sweepSubscriptions, syncSubscription } from "./premier-subscription.ts";
import type { SubscriptionRow } from "./premier-subscription-read.ts";
import { handlePlatformEvent } from "./platform-events.ts";
import type { PlatformDeps } from "./platform-event-deps.ts";

const PLACE = "00000000-0000-4000-8000-0000000000aa";
const OWNER = "00000000-0000-4000-8000-00000000d001";
const EDITOR = "00000000-0000-4000-8000-00000000d002";
const STRANGER = "00000000-0000-4000-8000-00000000d003";
const RETURN = `https://business.mesita.ai/places/${PLACE}/premier`;
const PRO_ENDS = "2027-06-22T12:00:00Z";
const YEAR_ON = "2027-12-05T12:00:00Z";

type Row = Record<string, unknown> & { id: string };
/** The place as premier_refill_check sees it. */
type Place = { kind: "new" | "upgrade" | "renew"; level: 0 | 1 | 2; refused?: string; until?: string };

function world(place: Place, opts: { flag: boolean; partners?: boolean; platform?: Record<string, unknown> }) {
  const tables: Record<string, Row[]> = {
    place_members: [
      { id: "m1", place_id: PLACE, consumer_id: OWNER, method: "google", role: "owner", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null },
      { id: "m2", place_id: PLACE, consumer_id: EDITOR, method: "google", role: "editor", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null },
    ],
    premier_refill_purchases: [],
    premier_subscriptions: [],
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
            until: place.until ?? (kind === "upgrade" ? PRO_ENDS : YEAR_ON),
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
      if (name === "premier_add_days") {
        // The paid-days ledger's own rule: one write per request id.
        const key = String(args.p_request_id);
        const replayed = applied.has(key);
        applied.add(key);
        if (!replayed) {
          tables.place_manual_premier.push({ id: `d${key}`, place_id: args.p_place_id as string, tier: 1, days: args.p_days, starts_at: new Date().toISOString(), ends_at: YEAR_ON, source: args.p_source, granted_by: args.p_by });
        }
        return { data: { result: "ok", replayed }, error: null };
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
          if (table === "premier_subscriptions") {
            // The table's one-live index.
            if (tables[table].some((r) => ["open", "active", "past_due"].includes(r.status as string))) return { data: null, error: { code: "23505", message: "duplicate key" } };
            const sub = { id: `00000000-0000-4000-8000-0000000005${String(++seq).padStart(2, "0")}`, stripe_checkout_session_id: null, stripe_subscription_id: null, current_period_end: null, cancel_at_period_end: false, stop_reason: null, invoice_url: null, last_invoice_id: null, refusal_code: null, synced_at: null, created_at: new Date().toISOString(), ...insert } as Row;
            tables[table].push(sub);
            return { data: { ...sub }, error: null };
          }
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
  const subs: Record<string, Record<string, unknown>> = {};
  const invoices: Array<Record<string, unknown>> = [];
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
        mode: p.mode ?? "payment",
        client_reference_id: p.client_reference_id ?? null,
        amount_total: p.line_items[0].price_data.unit_amount,
        currency: "usd",
        livemode: false,
      };
      return sessions[id];
    }
    if (method === "GET" && path.startsWith("checkout/sessions/")) return sessions[decodeURIComponent(path.split("/")[2])] ?? {};
    if (method === "GET" && path === "invoices") {
      const q = body as { subscription: string; status: string };
      return { data: invoices.filter((i) => i.subscription === q.subscription && i.status === q.status) };
    }
    if (path.startsWith("subscriptions/")) {
      const sub = subs[decodeURIComponent(path.split("/")[1])];
      if (method === "POST") Object.assign(sub, body);
      return sub;
    }
    return {};
  };
  const money = { stripe, livemode: false };
  /** Stripe's side of a paid Checkout: the session done, its subscription
   *  live, and the first invoice (US$0 when it starts with a trial). */
  const pay = (sessionId: string, firstInvoiceCents = 9900) => {
    Object.assign(sessions[sessionId], { status: "complete", payment_status: "paid", subscription: "sub_1" });
    subs.sub_1 = { id: "sub_1", status: firstInvoiceCents ? "active" : "trialing", cancel_at_period_end: false, current_period_end: Date.parse(YEAR_ON) / 1000 };
    invoices.push({ id: "in_1", subscription: "sub_1", status: "paid", amount_paid: firstInvoiceCents, currency: "usd", created: 1 });
  };
  const subRow = () => ({ ...tables.premier_subscriptions[0] }) as unknown as SubscriptionRow;
  return { admin, tables, rpcs, applied, stripe, money, calls, params, sessions, subs, invoices, pay, subRow };
}

const google = (id: string) => ({ id, email: `${id}@gmail.com`, emailLower: `${id}@gmail.com`, phone: null }) as unknown as AuthedUser;

async function start(w: ReturnType<typeof world>, who: string, body: Record<string, unknown> = {}) {
  const res = await startOwnerSubscription({ admin: w.admin, user: google(who) }, { place_id: PLACE, tier: 1, return_url: RETURN, ...body }, w.money);
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

async function renewal(w: ReturnType<typeof world>, who: string, renew: boolean) {
  const res = await setOwnerRenewal({ admin: w.admin, user: google(who) }, { place_id: PLACE, renew }, w.money);
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

/** The guest's one-time door, for the same place. */
async function guestStart(w: ReturnType<typeof world>, who: string) {
  const parsed = parseRefillStart({ place_id: PLACE, tier: 1, return_url: "https://mesita.ai/place/x" });
  if (!parsed.ok) throw new Error(parsed.code);
  const res = await startRefill({ admin: w.admin, user: google(who) }, parsed.start, w.money);
  return await res.json() as Record<string, unknown>;
}

const days = (w: ReturnType<typeof world>) => w.tables.place_manual_premier.length;

async function read(w: ReturnType<typeof world>, who: string, role: "owner" | "editor", sessionId: string | null = null) {
  const res = await readPlacePremier(w.admin, PLACE, role, { user: google(who), sessionId, money: w.money });
  return await res.json() as Record<string, unknown> & { packs?: Array<Record<string, unknown>> };
}

// ── The flag ──────────────────────────────────────────────────────────────

Deno.test("flag off: start answers 404 not_available with no row and no Stripe; the read adds only the read-only catalog (MESITA-6246)", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: false });
  const res = await start(w, OWNER);
  assertEquals([res.status, res.body.code], [404, "not_available"]);
  assertEquals(w.tables.premier_subscriptions.length, 0);
  assertEquals(w.calls, []);
  const body = await read(w, OWNER, "owner");
  assertEquals(Object.keys(body).sort(), ["ads", "catalog", "level", "ok", "role", "upgrades"]);
  // MESITA-6405: the catalog's prices are one in every country: no country read.
  assertEquals(w.rpcs, [], "no check, no quote, no settle with the flag off");
});

// ── Who may start ─────────────────────────────────────────────────────────

Deno.test("money: the owner gets a yearly subscription Checkout on Mesita's account for the server's amount; the row is the owner's; no one-time purchase is written", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  const { status, body } = await start(w, OWNER, { tier: 1, amount_cents: 1, price: 1 });
  assertEquals(status, 200);
  assertEquals([body.url, body.mode, body.first_charge_at], ["https://checkout.stripe.com/c/pay/cs_1", "subscription", undefined]);
  const [row] = w.tables.premier_subscriptions;
  assertEquals([row.consumer_id, row.status, row.amount_cents, row.stripe_checkout_session_id], [OWNER, "open", 9900, "cs_1"]);
  assertEquals(w.tables.premier_refill_purchases.length, 0);
  const p = w.params[0] as Record<string, unknown> & { line_items: Array<{ price_data: { unit_amount: number; recurring: { interval: string } } }>; success_url: string; subscription_data: Record<string, unknown>; metadata: Record<string, string> };
  assertEquals([p.mode, p.line_items[0].price_data.unit_amount, p.line_items[0].price_data.recurring.interval], ["subscription", 9900, "year"]);
  assertEquals(p.success_url, `${RETURN}?refill={CHECKOUT_SESSION_ID}`);
  assertEquals([p.client_reference_id, p.metadata.mesita_kind, p.metadata.subscription_row_id], [row.id, "premier_subscription", row.id]);
  assert(!("trial_end" in p.subscription_data), "a Free place is charged today");
  assertEquals(days(w), 0, "nothing is granted before Stripe says paid");
});

Deno.test("money: a place with paid days left starts with a trial to the day they end, so no day is paid twice; under Stripe's 48 hours it charges today", async () => {
  const DAY = 86_400_000;
  const now = Date.parse("2026-12-19T00:00:00Z");
  const paidUntil = now + 200 * DAY;
  const until = new Date(paidUntil + 365 * DAY).toISOString();
  assertEquals(firstChargeAt({ kind: "renew", until }, now), paidUntil);
  assertEquals(firstChargeAt({ kind: "renew", until: new Date(now + 366 * DAY).toISOString() }, now), null);
  assertEquals(firstChargeAt({ kind: "new", until }, now), null);
  // Stripe's longest trial is 730 days.
  assertEquals(firstChargeAt({ kind: "renew", until: new Date(now + 1500 * DAY).toISOString() }, now), now + 729 * DAY);

  const end = Date.now() + 200 * DAY;
  const w = world({ kind: "renew", level: 1, until: new Date(end + 365 * DAY).toISOString() }, { flag: true });
  const { body } = await start(w, OWNER);
  assertEquals(body.first_charge_at, new Date(end).toISOString());
  const p = w.params[0] as { subscription_data: { trial_end: number } };
  assertEquals(p.subscription_data.trial_end, Math.floor(end / 1000));
});

Deno.test("money (MESITA-6405): the Premier checkout charges the one default price; a country entry left in an older row is never charged", async () => {
  const platform = { place_create_cents: { default: 1000 }, premier_pro_cents: { default: 10000, MX: 4900 }, premier_max_cents: { default: 100000, MX: 49900 }, updated_at: "t", updated_by: "x" };
  for (const tier of [1] as const) {
    const w = world({ kind: "new", level: 0 }, { flag: true, platform });
    const { status } = await start(w, OWNER, { tier });
    assertEquals(status, 200);
    const [row] = w.tables.premier_subscriptions;
    const p = w.params[0] as { line_items: Array<{ price_data: { unit_amount: number } }> };
    const want = 10000;
    assertEquals([row.amount_cents, p.line_items[0].price_data.unit_amount], [want, want], `tier ${tier}`);
    assertEquals(w.rpcs.includes("place_country"), false, "no country is read to price it");
  }
});

Deno.test("flag on: an editor and a Google account with no seat get 403 owner_only, no row, no Stripe", async () => {
  for (const who of [EDITOR, STRANGER]) {
    const w = world({ kind: "new", level: 0 }, { flag: true });
    const { status, body } = await start(w, who);
    assertEquals([status, body.code], [403, "owner_only"], who);
    assertEquals(w.tables.premier_subscriptions.length, 0);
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

Deno.test("flag on: a place that cannot take Premier (archived, a Max place) is refused with the place's code; no row, no Stripe", async () => {
  for (const code of ["downgrade", "archived"] as const) {
    const w = world({ kind: "renew", level: 2, refused: code }, { flag: true });
    const { status, body } = await start(w, OWNER);
    assertEquals([status, body.ok, body.code], [200, false, code]);
    assertEquals(w.tables.premier_subscriptions.length, 0);
    assertEquals(w.calls, []);
  }
});

Deno.test("money: one subscription per place: a second start resumes the owner's open Checkout, and a paid place answers subscribed; never a second Checkout", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  await start(w, OWNER);
  const again = await start(w, OWNER);
  assertEquals([again.body.ok, again.body.url, again.body.resumed], [true, "https://checkout.stripe.com/c/pay/cs_1", true]);
  w.pay("cs_1");
  const paid = await start(w, OWNER);
  assertEquals([paid.body.ok, paid.body.code], [false, "subscribed"]);
  assertEquals(w.calls.filter((c) => c === "POST checkout/sessions").length, 1);
  assertEquals(w.tables.premier_subscriptions.length, 1);
});

Deno.test("MESITA-6696: Max is retired; a start for tier 2 is refused tier_retired, no row, no Stripe", async () => {
  const w = world({ kind: "upgrade", level: 1 }, { flag: true });
  const { status, body } = await start(w, OWNER, { tier: 2 });
  assertEquals([status, body.code], [400, "tier_retired"]);
  assertEquals(w.tables.premier_subscriptions.length, 0);
  assertEquals(w.calls, []);
});

// ── The read: the quote and the settle ───────────────────────────────────

Deno.test("read, flag on: the owner sees Premier, the one plan, with kind, amount and end date; an editor sees it refused owner_only", async () => {
  const w = world({ kind: "upgrade", level: 1 }, { flag: true });
  w.tables.place_manual_premier.push({ id: "d0", place_id: PLACE, tier: 1, starts_at: "2026-06-22T12:00:00Z", ends_at: PRO_ENDS, source: "admin", granted_by: null });
  const mine = await read(w, OWNER, "owner");
  assertEquals(mine.plans, true);
  assertEquals(mine.plan, { tier: 1, ends_at: PRO_ENDS });
  assertEquals(mine.packs!.map((p) => [p.tier, p.kind, p.price_cents, p.currency, p.ends_at, p.available]), [
    [1, "renew", 9900, "usd", YEAR_ON, true],
  ]);
  assert(mine.no_refund && typeof (mine.no_refund as { en: unknown }).en === "string");
  const editor = await read(w, EDITOR, "editor");
  assertEquals(editor.packs!.map((p) => [p.available, p.code]), [[false, "owner_only"]]);
});

Deno.test("money: with partner codes on, the read says so and each plan's price with a code is 20% off, rounded half up (9900 to 7920)", async () => {
  const off = await read(world({ kind: "upgrade", level: 1 }, { flag: true }), OWNER, "owner");
  assertEquals(off.partner_codes, false);
  assertEquals(off.packs!.map((p) => p.with_code_cents), [undefined]);
  const on = await read(world({ kind: "upgrade", level: 1 }, { flag: true, partners: true }), OWNER, "owner");
  assertEquals(on.partner_codes, true);
  assertEquals(on.packs!.map((p) => [p.price_cents, p.with_code_cents]), [[9900, 7920]]);
});

Deno.test("money: a paid subscription Checkout adds one year, once, even when two reads race; the page then says it renews", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  const { body } = await start(w, OWNER);
  assertEquals(body.ok, true);
  w.pay("cs_1");

  const [a, b] = await Promise.all([read(w, OWNER, "owner", "cs_1"), read(w, OWNER, "owner", "cs_1")]);
  for (const r of [a, b]) {
    assertEquals((r.purchase as { status: string }).status, "granted");
    const sub = r.subscription as Record<string, unknown>;
    assertEquals([sub.status, sub.renews, sub.mine, sub.amount_cents], ["active", true, true, 9900]);
    assertEquals((r.subscribe as Record<string, unknown>).code, "subscribed");
  }
  assertEquals(days(w), 1, "the year was written once");
  const [day] = w.tables.place_manual_premier;
  assertEquals([day.days, day.source, day.granted_by], [365, "purchase", OWNER]);
  assertEquals([w.subRow().status, w.subRow().stripe_subscription_id, w.subRow().last_invoice_id], ["active", "sub_1", "in_1"]);
  // More reads, the cron and Stripe's own events add nothing more.
  await read(w, OWNER, "owner", "cs_1");
  await syncSubscription(w.admin, w.stripe, w.subRow());
  assertEquals(days(w), 1);
  // An editor sees it, but it is not theirs to cancel.
  const editor = await read(w, EDITOR, "editor");
  assertEquals((editor.subscription as Record<string, unknown>).mine, false);
});

Deno.test("money: a trial's US$0 invoice adds no days; the renewal's paid invoice adds its year once, 366 days over a leap day", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  await start(w, OWNER);
  w.pay("cs_1", 0);
  await syncSubscription(w.admin, w.stripe, w.subRow());
  assertEquals([w.subRow().status, days(w), w.subRow().last_invoice_id], ["active", 0, null]);

  const start28 = Date.parse("2027-12-05T00:00:00Z") / 1000;
  const leap = { lines: { data: [{ period: { start: start28, end: Date.parse("2028-12-05T00:00:00Z") / 1000 } }] } };
  assertEquals([invoiceDays(leap), invoiceDays({})], [366, 365]);
  w.subs.sub_1.status = "active";
  w.invoices.push({ id: "in_2", subscription: "sub_1", status: "paid", amount_paid: 9900, currency: "usd", created: 2, ...leap });
  await Promise.all([syncSubscription(w.admin, w.stripe, w.subRow()), syncSubscription(w.admin, w.stripe, w.subRow())]);
  await syncSubscription(w.admin, w.stripe, w.subRow());
  assertEquals(w.tables.place_manual_premier.map((d) => d.days), [366]);
  assertEquals(w.subRow().last_invoice_id, "in_2");
  // An invoice in another currency, or one not paid, is never days.
  w.invoices.push({ id: "in_3", subscription: "sub_1", status: "paid", amount_paid: 9900, currency: "mxn", created: 3 }, { id: "in_4", subscription: "sub_1", status: "open", amount_paid: 0, currency: "usd", created: 4 });
  await syncSubscription(w.admin, w.stripe, w.subRow());
  assertEquals(days(w), 1);
});

Deno.test("money: a failed renewal reads past_due with Stripe's page to pay it, adds no days; once Stripe gives up the row ends and the place can be sold Premier again", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  await start(w, OWNER);
  w.pay("cs_1");
  await syncSubscription(w.admin, w.stripe, w.subRow());
  w.subs.sub_1.status = "past_due";
  w.invoices.push({ id: "in_2", subscription: "sub_1", status: "open", amount_paid: 0, currency: "usd", created: 2, hosted_invoice_url: "https://invoice.stripe.com/i/in_2" });
  // Stripe's event, or the cron, reads it; a page read within ten minutes of
  // the last one shows the row as it stands.
  await syncSubscription(w.admin, w.stripe, w.subRow());
  const mine = await read(w, OWNER, "owner");
  const sub = mine.subscription as Record<string, unknown>;
  assertEquals([sub.status, sub.invoice_url], ["past_due", "https://invoice.stripe.com/i/in_2"]);
  assertEquals(days(w), 1);
  const editor = await read(w, EDITOR, "editor");
  assert(!("invoice_url" in (editor.subscription as Record<string, unknown>)), "only the payer gets the pay link");
  // Stripe gave up: the row ends, and the place can be sold Premier again.
  w.subs.sub_1.status = "canceled";
  await syncSubscription(w.admin, w.stripe, w.subRow());
  assertEquals(w.subRow().status, "ended");
  const after = await read(w, OWNER, "owner");
  assertEquals([after.subscription, (after.subscribe as Record<string, unknown>).available], [null, true]);
});

Deno.test("auth: only the owner whose card pays turns renewal off or on; an editor, a stranger and a second owner get 403 and Stripe is not called", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  await start(w, OWNER);
  w.pay("cs_1");
  await syncSubscription(w.admin, w.stripe, w.subRow());
  w.tables.place_members.push({ id: "m3", place_id: PLACE, consumer_id: STRANGER, method: "google", role: "owner", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null });
  const before = w.calls.length;
  for (const who of [EDITOR, STRANGER, "00000000-0000-4000-8000-00000000d004"]) {
    const res = await renewal(w, who, false);
    assertEquals([res.status, res.body.code], [403, "owner_only"], who);
  }
  assertEquals(w.calls.length, before);
  assertEquals(w.subs.sub_1.cancel_at_period_end, false);

  const off = await renewal(w, OWNER, false);
  assertEquals([off.status, (off.body.subscription as Record<string, unknown>).renews], [200, false]);
  assertEquals([w.subs.sub_1.cancel_at_period_end, w.subRow().stop_reason, w.subRow().status], [true, "owner", "active"]);
  assert(!w.calls.some((c) => c.startsWith("DELETE")), "never Stripe's DELETE");
  assertEquals(days(w), 1, "the paid year stays");
  const on = await renewal(w, OWNER, true);
  assertEquals([(on.body.subscription as Record<string, unknown>).renews, w.subs.sub_1.cancel_at_period_end, w.subRow().stop_reason], [true, false, null]);
});

Deno.test("money: the payer no longer owns the place (a move, a transfer): the next read of Stripe turns renewal off, keeps the paid days, and the new owner may subscribe", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  await start(w, OWNER);
  w.pay("cs_1");
  await syncSubscription(w.admin, w.stripe, w.subRow());
  // The place moves: the old owner's seat is revoked, a new owner holds it.
  w.tables.place_members[0].revoked_at = "2026-12-19T00:00:00Z";
  w.tables.place_members.push({ id: "m3", place_id: PLACE, consumer_id: STRANGER, method: "google", role: "owner", verified_at: "2026-11-01T00:00:00Z", expires_at: "infinity", revoked_at: null });
  const swept = await sweepSubscriptions(w.admin, w.stripe, false, 50, Date.now() + 7 * 3_600_000);
  assertEquals(swept, { synced: 1, failed: 0 });
  assertEquals([w.subs.sub_1.cancel_at_period_end, w.subRow().cancel_at_period_end, w.subRow().stop_reason], [true, true, "owner_changed"]);
  assertEquals(days(w), 1);
  // The new owner cannot touch the old owner's subscription.
  assertEquals((await renewal(w, STRANGER, true)).status, 403);
  // It ends at the period's end; then the new owner subscribes with their card.
  w.subs.sub_1.status = "canceled";
  await syncSubscription(w.admin, w.stripe, w.subRow());
  const mine = await start(w, STRANGER);
  assertEquals([mine.status, mine.body.ok], [200, true]);
  assertEquals(w.tables.premier_subscriptions.map((r) => [r.consumer_id, r.status]), [[OWNER, "ended"], [STRANGER, "open"]]);
});

Deno.test("money: an archived place stops renewing", async () => {
  const place: Place = { kind: "new", level: 0 };
  const w = world(place, { flag: true });
  await start(w, OWNER);
  w.pay("cs_1");
  await syncSubscription(w.admin, w.stripe, w.subRow());
  assertEquals(w.subs.sub_1.cancel_at_period_end, false);
  place.refused = "archived";
  await syncSubscription(w.admin, w.stripe, w.subRow());
  assertEquals([w.subs.sub_1.cancel_at_period_end, w.subRow().stop_reason], [true, "place_off"]);
});

Deno.test("money: the guest's one-time door is refused subscribed while the place renews by itself, and sells again once renewal is off", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  await start(w, OWNER);
  // An unpaid Checkout blocks no one.
  w.pay("cs_1");
  await syncSubscription(w.admin, w.stripe, w.subRow());
  const refused = await guestStart(w, STRANGER);
  assertEquals([refused.ok, refused.code], [false, "subscribed"]);
  assertEquals(w.tables.premier_refill_purchases.length, 0);
  assertEquals(w.calls.filter((c) => c === "POST checkout/sessions").length, 1);
  await renewal(w, OWNER, false);
  const sold = await guestStart(w, STRANGER);
  assertEquals(sold.ok, true);
});

Deno.test("webhook: Stripe's invoice and subscription events only name the row, which is read again from Stripe; another product's subscription is ignored", async () => {
  const w = world({ kind: "new", level: 0 }, { flag: true });
  await start(w, OWNER);
  const deps = { admin: w.admin, stripe: w.stripe, livemode: false, nowMs: Date.now(), background: () => {} } as unknown as PlatformDeps;
  const event = (id: string, type: string, object: Record<string, unknown>) => ({ id, type, livemode: false, created: Math.floor(Date.now() / 1000), data: { object } });
  const row = w.subRow();

  // Completed before Stripe's session reads paid: 5xx, so Stripe sends again.
  const early = await handlePlatformEvent(deps, event("evt_1", "checkout.session.completed", { id: "cs_1", mode: "subscription", metadata: { mesita_kind: "premier_subscription", subscription_row_id: row.id } }));
  assertEquals([early.status, days(w)], [500, 0]);
  w.pay("cs_1");
  const done = await handlePlatformEvent(deps, event("evt_2", "checkout.session.completed", { id: "cs_1", mode: "subscription", metadata: { mesita_kind: "premier_subscription", subscription_row_id: row.id } }));
  assertEquals([done.status, done.body.outcome, days(w)], [200, "active", 1]);

  // A forged amount in the payload is never days: only Stripe's own list is.
  const forged = await handlePlatformEvent(deps, event("evt_3", "invoice.paid", { id: "in_forged", amount_paid: 9900, currency: "usd", parent: { subscription_details: { subscription: "sub_1", metadata: {} } } }));
  assertEquals([forged.status, forged.body.kind, days(w)], [200, "premier_subscription", 1]);
  w.invoices.push({ id: "in_2", subscription: "sub_1", status: "paid", amount_paid: 9900, currency: "usd", created: 2 });
  await handlePlatformEvent(deps, event("evt_4", "invoice.paid", { id: "in_2", subscription: "sub_1" }));
  assertEquals(days(w), 2);

  const other = await handlePlatformEvent(deps, event("evt_5", "invoice.paid", { id: "in_x", subscription: "sub_other" }));
  assertEquals(other.body.ignored, "not_mesita");
  w.subs.sub_1.status = "canceled";
  const gone = await handlePlatformEvent(deps, event("evt_6", "customer.subscription.deleted", { id: "sub_1", metadata: {} }));
  assertEquals([gone.body.outcome, w.subRow().status], ["ended", "ended"]);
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
  assertEquals(mine.packs!.map((p) => [p.available, p.code]), [[false, "in_progress"]]);
  // Its Checkout's lifetime over, the row no longer blocks the page.
  w.tables.premier_refill_purchases[0].created_at = new Date(Date.now() - 40 * 60_000).toISOString();
  const later = await read(w, OWNER, "owner");
  assertEquals(later.packs!.map((p) => p.available), [true]);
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
