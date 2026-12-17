// ADMIN › PRICING (MESITA-6354, Pato, 2026-12-08): the one page where Pato
// sets every price on the platform by hand. Served by admin-pricing-get and
// admin-pricing-save; the only writer of the voucher prices and bonuses
// (cashback_defaults.voucher_prices_cents, small/medium/big_bonus_bps) and of
// public.platform_prices.
//
// The page, in order:
//   1–3. Small, Medium, Big: a price per selling currency (MXN, USD, CAD)
//        and a bonus percent. The bonus amount is worked out from the
//        percent, never typed. Every place sells the same three; a place
//        only switches each on or off.
//   4.   Mesita's fee on Buy Credits and Pay Bill: 5 %, shown, never edited.
//   5–6. Adding a place, and a year of Premier (column premier_pro_cents,
//        the one plan sold, MESITA-6696): one price for every country, in
//        US$. Premier Max is retired: premier_max_cents stays stored and read
//        (old Max purchases), and a save naming it is refused with 400
//        plan_retired before anything is read (MESITA-6818).
//   8.   Credit line sizes: US$1,000, US$10,000 and US$100,000, shown (set in code).
//
// THE GUARD (the one Admin › Offers had, MESITA-5634/6016): the get answers
// one stamp per section (`voucher_stamp`, `platform_stamp`) made of that
// section's stored numbers; a save that carries a section must send its stamp
// back, else 409 `config_conflict` and nothing is written, so a tab opened
// before another save never undoes it. Each write is an UPDATE conditional on
// the `updated_at` of the one read it was judged against.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type AddFunnel, addFunnelWeeks } from "../places/add-funnel.ts";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { writeVoucherPricingRow } from "../wallet/cashback-save.ts";
import {
  BONUS_WAIT_SEC,
  MESITA_FEE_BPS_VOUCHER,
  MIN_CHARGE_CENTS,
  PRICED_VOUCHERS,
  type PricedVoucher,
  type TypedVoucherPrices,
  VOUCHER_CURRENCY_LIST,
  VOUCHER_PRICE_MAX_CENTS,
  type VoucherPriceRow,
  voucherPricesFrom,
  voucherPricesRuleBroken,
} from "../wallet/money.ts";
import { CASHBACK_DEFAULTS, CASHBACK_RATE_COLUMNS, type CashbackRates, PACKAGE_BONUS_MAX_BPS, packageRuleBroken, VOUCHER_PRICE_COLUMNS } from "../wallet/cashback.ts";
import { CREDIT_LINE_CATALOG_USD_CENTS } from "../business/credit-lines.ts";
import {
  type CountryPrices,
  countryPricesRuleBroken,
  PLATFORM_PRICE_CURRENCY,
  PLATFORM_PRICE_KEYS,
  PLATFORM_PRICE_MAX_CENTS,
  PLATFORM_PRICE_MIN_CENTS,
  type PlatformPriceKey,
  type PlatformPrices,
  readPlatformPrices,
} from "./platform-prices.ts";
import { boostLivemode, boostStripeKey, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import {
  type CatalogPrice,
  ensureCatalogPrice,
  keyNotConfigured,
  missingStripeKeyVar,
  readCatalogPrices,
  STRIPE_CATALOG,
  storeCatalogPrices,
} from "./stripe-catalog.ts";

/** The Stripe a save makes Prices with (MESITA-6460): Premier's universe,
 *  STRIPE_MODE as Pato set it, never forced. `stripe` null: the key is
 *  missing and `keyVar` names the env var that fixes it. */
type PricingStripe = { stripe: StripeCall | null; livemode: boolean; keyVar: string };

function envPricingStripe(): PricingStripe {
  const key = boostStripeKey();
  return { stripe: key ? stripeClient(key) : null, livemode: boostLivemode(), keyVar: missingStripeKeyVar() };
}

export type VoucherSection = { prices: TypedVoucherPrices; bonus_bps: Record<PricedVoucher, number> };

/** A section's numbers as one opaque string. Pure. */
export function voucherStamp(v: VoucherSection): string {
  const cur = VOUCHER_CURRENCY_LIST.map((r) => r.code.toLowerCase());
  const prices = cur.map((c) => PRICED_VOUCHERS.map((k) => v.prices[c]?.[k]).join("/")).join(",");
  return `v2:${prices}:${PRICED_VOUCHERS.map((k) => v.bonus_bps[k]).join(",")}`;
}
export function platformStamp(p: PlatformPrices): string {
  const one = (m: CountryPrices) => Object.keys(m).sort().map((k) => `${k}=${m[k]}`).join(";");
  return `p2:${PLATFORM_PRICE_KEYS.map((k) => one(p[k])).join("|")}`;
}

type VoucherState = { section: VoucherSection; rates: CashbackRates; updatedAt: string | null };

/** The stored voucher prices and bonuses with the row's `updated_at`, in one
 *  read. The prices are the live table (typed, else the old base ×
 *  multiplier), so the page shows exactly what a guest pays. Throws. */
async function readVoucherState(admin: SupabaseClient): Promise<VoucherState> {
  const { data, error } = await admin
    .from("cashback_defaults")
    .select(`${CASHBACK_RATE_COLUMNS}, ${VOUCHER_PRICE_COLUMNS}, updated_at`)
    .eq("id", true)
    .maybeSingle();
  if (error) throw new Error(`cashback_defaults: ${error.message}`);
  const row = (data ?? null) as (Record<string, unknown> & { updated_at?: string }) | null;
  const rates: CashbackRates = row
    ? {
      returning_bps: row.returning_bps as number,
      welcome_bonus_bps: row.welcome_bonus_bps as number,
      small_bonus_bps: row.small_bonus_bps as number,
      medium_bonus_bps: row.medium_bonus_bps as number,
      big_bonus_bps: row.big_bonus_bps as number,
    }
    : { ...CASHBACK_DEFAULTS };
  const table = voucherPricesFrom(row as VoucherPriceRow | null);
  const prices: TypedVoucherPrices = {};
  for (const [cur, t] of Object.entries(table)) {
    prices[cur] = { voucher_200: t.voucher_200, voucher_1000: t.voucher_1000, voucher_5000: t.voucher_5000 };
  }
  return {
    section: { prices, bonus_bps: { voucher_200: rates.small_bonus_bps, voucher_1000: rates.medium_bonus_bps, voucher_5000: rates.big_bonus_bps } },
    rates,
    updatedAt: row?.updated_at ?? null,
  };
}

/** The numbers the page checks a box against, from the server. */
const PRICING_LIMITS = {
  bonus_max_bps: PACKAGE_BONUS_MAX_BPS,
  voucher_price_max_cents: VOUCHER_PRICE_MAX_CENTS,
  voucher_price_min_cents: Object.fromEntries(VOUCHER_CURRENCY_LIST.map((r) => [r.code.toLowerCase(), MIN_CHARGE_CENTS[r.code.toLowerCase()] ?? 1])),
  platform_price_min_cents: PLATFORM_PRICE_MIN_CENTS,
  platform_price_max_cents: PLATFORM_PRICE_MAX_CENTS,
} as const;

/** admin-pricing-get's answer. */
export async function adminPricingGet(admin: SupabaseClient, livemode: boolean = boostLivemode()): Promise<Response> {
  let vouchers: VoucherState;
  let platform: Awaited<ReturnType<typeof readPlatformPrices>>;
  try {
    [vouchers, platform] = await Promise.all([readVoucherState(admin), readPlatformPrices(admin, { strict: true })]);
  } catch (err) {
    return internal("read", err);
  }
  // MESITA-6390: the add funnel's last weeks, counted on this read from the
  // raw funnel_events (Rules §2). A failed count leaves the prices standing.
  let addFunnel: AddFunnel | null = null;
  try {
    addFunnel = await addFunnelWeeks(admin);
  } catch (err) {
    console.error("[admin-pricing] add_funnel", JSON.stringify({ error: errorMessage(err) }));
  }
  // MESITA-6460: the Stripe Price each price charges in this mode; a failed
  // read leaves the prices standing (null), the page then offers no hint.
  let stripePrices: Record<string, { price_id: string; product_id: string; unit_amount_cents: number } | null> | null = null;
  try {
    const stored = await readCatalogPrices(admin, livemode);
    stripePrices = Object.fromEntries(PLATFORM_PRICE_KEYS.map((k) => {
      const r = stored[k];
      return [k, r ? { price_id: r.priceId, product_id: r.productId, unit_amount_cents: r.unitAmountCents } : null];
    }));
  } catch (err) {
    console.error("[admin-pricing] stripe_prices", JSON.stringify({ error: errorMessage(err) }));
  }
  return json({
    ok: true,
    add_funnel: addFunnel,
    stripe_prices: stripePrices,
    stripe_livemode: livemode,
    currencies: VOUCHER_CURRENCY_LIST.map((r) => ({ code: r.code.toLowerCase(), country: r.country })),
    vouchers: vouchers.section,
    voucher_stamp: voucherStamp(vouchers.section),
    voucher_updated_at: vouchers.updatedAt,
    fee_bps: MESITA_FEE_BPS_VOUCHER,
    bonus_wait_sec: BONUS_WAIT_SEC,
    platform: platform.prices,
    platform_currency: PLATFORM_PRICE_CURRENCY,
    platform_stamp: platformStamp(platform.prices),
    platform_updated_at: platform.updatedAt,
    platform_updated_by: platform.updatedBy,
    credit_line_sizes_usd_cents: [...CREDIT_LINE_CATALOG_USD_CENTS],
    limits: PRICING_LIMITS,
  });
}

function internal(where: string, err: unknown): Response {
  const requestId = crypto.randomUUID();
  console.error("[admin-pricing] internal", JSON.stringify({ request_id: requestId, where, error: errorMessage(err) }));
  return json({ ok: false, code: "internal", request_id: requestId, error: `Something went wrong. Try again; if it repeats, send Mesita this code: ${requestId}.` }, 500);
}
const conflict = (what: string) =>
  json({ ok: false, code: "config_conflict", error: `${what} changed since this page loaded. Reload, then save.` }, 409);
const bad = (error: string, field?: string, code = "invalid_prices") => json({ ok: false, code, ...(field ? { field } : {}), error }, 400);
const isStamp = (v: unknown): v is string => typeof v === "string" && v !== "";

/** The voucher part of a save: whatever it sends merged over the stored
 *  section, judged whole. Pure. */
export function mergeVoucherInput(
  input: Record<string, unknown>,
  saved: VoucherSection,
  rates: CashbackRates,
): { ok: true; section: VoucherSection } | { ok: false; error: string; field?: string } {
  const prices: TypedVoucherPrices = JSON.parse(JSON.stringify(saved.prices));
  if (input.prices !== undefined) {
    if (!input.prices || typeof input.prices !== "object" || Array.isArray(input.prices)) return { ok: false, error: "prices must be an object by currency.", field: "prices" };
    for (const [cur, row] of Object.entries(input.prices as Record<string, unknown>)) {
      if (!prices[cur]) return { ok: false, error: `${cur.toUpperCase()} does not sell vouchers.`, field: "prices" };
      if (!row || typeof row !== "object" || Array.isArray(row)) return { ok: false, error: `prices.${cur} must be an object by voucher.`, field: "prices" };
      for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
        if (!(PRICED_VOUCHERS as readonly string[]).includes(k)) return { ok: false, error: `${k} is not a voucher on sale.`, field: "prices" };
        prices[cur][k as PricedVoucher] = v as number;
      }
    }
  }
  // Medium is off sale and has no box in Admin (MESITA-7271): when a save does
  // not name it, it follows Small and Big, so the ladder Small ≤ Medium ≤ Big
  // never refuses a save of the two that sell.
  const sentPrice = (cur: string) => (input.prices as Record<string, Record<string, unknown>> | undefined)?.[cur]?.voucher_1000 !== undefined;
  for (const cur of Object.keys(prices)) {
    if (!sentPrice(cur)) prices[cur].voucher_1000 = between(prices[cur].voucher_1000, prices[cur].voucher_200, prices[cur].voucher_5000);
  }
  const broken = voucherPricesRuleBroken(prices);
  if (broken) return { ok: false, error: broken, field: "prices" };
  const bonus = { ...saved.bonus_bps };
  if (input.bonus_bps !== undefined) {
    if (!input.bonus_bps || typeof input.bonus_bps !== "object" || Array.isArray(input.bonus_bps)) return { ok: false, error: "bonus_bps must be an object by voucher.", field: "bonus_bps" };
    for (const [k, v] of Object.entries(input.bonus_bps as Record<string, unknown>)) {
      if (!(PRICED_VOUCHERS as readonly string[]).includes(k)) return { ok: false, error: `${k} is not a voucher on sale.`, field: "bonus_bps" };
      bonus[k as PricedVoucher] = v as number;
    }
  }
  if ((input.bonus_bps as Record<string, unknown> | undefined)?.voucher_1000 === undefined) {
    bonus.voucher_1000 = between(bonus.voucher_1000, bonus.voucher_200, bonus.voucher_5000);
  }
  const ruleBroken = packageRuleBroken({
    returning_bps: rates.returning_bps,
    welcome_bonus_bps: Math.max(rates.welcome_bonus_bps, bonus.voucher_200),
    small_bonus_bps: bonus.voucher_200,
    medium_bonus_bps: bonus.voucher_1000,
    big_bonus_bps: bonus.voucher_5000,
  });
  if (ruleBroken) return { ok: false, error: ruleBroken, field: "bonus_bps" };
  return { ok: true, section: { prices, bonus_bps: bonus } };
}

/** `v` moved into [lo, hi]; `v` itself when lo > hi, so the ladder check names the real problem. */
const between = (v: number, lo: number, hi: number): number => (lo > hi ? v : Math.min(Math.max(v, lo), hi));

/** Max's stored price: kept and read for old Max purchases, never saved. */
const RETIRED_PRICE_KEY = "premier_max_cents" as const;
const RETIRED_ERROR = "Premier Max is retired: Premier is one plan, and its price is the only Premier price to save.";

/** The platform part of a save: each sent price replaces the stored one
 *  whole. A price with a country of its own answers price_key_not_default
 *  (MESITA-6388). Pure. */
export function mergePlatformInput(
  body: Record<string, unknown>,
  saved: PlatformPrices,
): { ok: true; prices: PlatformPrices; changed: PlatformPriceKey[] } | { ok: false; error: string; field: string; code?: string } {
  const label: Record<PlatformPriceKey, string> = {
    place_create_cents: "The price to add a place",
    premier_pro_cents: "Premier",
    premier_max_cents: "Premier Max",
  };
  const next = { ...saved };
  const changed: PlatformPriceKey[] = [];
  for (const k of PLATFORM_PRICE_KEYS) {
    if (body[k] === undefined) continue;
    const broken = countryPricesRuleBroken(label[k], body[k]);
    if (broken) return { ok: false, error: broken.error, field: k, code: broken.code };
    next[k] = { ...(body[k] as CountryPrices) };
    changed.push(k);
  }
  // MESITA-6818: Max is retired (MESITA-6696), so its price is never saved,
  // and no Premier-under-Max order is checked: no door sells Max, so no
  // upgrade quote reads the pair.
  if (changed.includes(RETIRED_PRICE_KEY)) return { ok: false, error: RETIRED_ERROR, field: RETIRED_PRICE_KEY, code: "plan_retired" };
  return { ok: true, prices: next, changed };
}

/** admin-pricing-save. */
export async function adminPricingSave(
  ctx: { admin: SupabaseClient; user: { id: string; email?: string | null } },
  body: Record<string, unknown>,
  pay: PricingStripe = envPricingStripe(),
): Promise<Response> {
  if (["fee_bps", "voucher_fee_bps", "voucher_fee_min_bps", "voucher_fee_max_bps"].some((k) => body[k] !== undefined)) {
    return json({ ok: false, code: "fee_locked", error: "Mesita's fee is 5% everywhere and cannot be changed." }, 400);
  }
  if (body[RETIRED_PRICE_KEY] !== undefined) return bad(RETIRED_ERROR, RETIRED_PRICE_KEY, "plan_retired");
  const vInput = body.vouchers;
  const savesVouchers = vInput !== undefined;
  const savesPlatform = PLATFORM_PRICE_KEYS.some((k) => body[k] !== undefined);
  if (!savesVouchers && !savesPlatform) return json({ ok: false, code: "nothing_to_save", error: "Nothing to save." }, 400);
  if (savesVouchers && (!vInput || typeof vInput !== "object" || Array.isArray(vInput))) return bad("vouchers must be an object.", "vouchers");
  if (savesVouchers && !isStamp(body.expected_voucher_stamp)) return conflict("The voucher prices");
  if (savesPlatform && !isStamp(body.expected_platform_stamp)) return conflict("The place and Premier prices");

  let vState: VoucherState | null = null;
  let pState: Awaited<ReturnType<typeof readPlatformPrices>> | null = null;
  try {
    [vState, pState] = await Promise.all([
      savesVouchers ? readVoucherState(ctx.admin) : null,
      savesPlatform ? readPlatformPrices(ctx.admin, { strict: true }) : null,
    ]);
  } catch (err) {
    return internal("read", err);
  }
  if (vState && body.expected_voucher_stamp !== voucherStamp(vState.section)) return conflict("The voucher prices");
  if (pState && body.expected_platform_stamp !== platformStamp(pState.prices)) return conflict("The place and Premier prices");

  // Judge everything before writing anything.
  const v = vState ? mergeVoucherInput(vInput as Record<string, unknown>, vState.section, vState.rates) : null;
  if (v && !v.ok) return bad(v.error, v.field);
  const p = pState ? mergePlatformInput(body, pState.prices) : null;
  if (p && !p.ok) return bad(p.error, p.field, p.code);

  const by = ctx.user.email ?? ctx.user.id;
  const now = new Date().toISOString();
  const answer: Record<string, unknown> = { ok: true };

  // MESITA-6460: every saved platform price is a Stripe Price first, so the
  // stored row and the Price the next Checkout charges never disagree. No
  // key, or Stripe refusing, writes nothing.
  const catalog: CatalogPrice[] = [];
  if (pState && p?.ok && p.changed.length > 0) {
    if (!pay.stripe) {
      console.error("[admin-pricing-save] not_configured", JSON.stringify({ env_var: pay.keyVar }));
      return json(keyNotConfigured(pay.keyVar), 503);
    }
    const tag = `${pay.livemode ? "live" : "test"}-${Date.parse(pState.updatedAt ?? "") || 0}`;
    try {
      for (const k of p.changed) catalog.push(await ensureCatalogPrice(pay.stripe, k, p.prices[k].default, pay.livemode, tag));
    } catch (err) {
      console.error("[admin-pricing-save] stripe", JSON.stringify({ changed: p.changed, error: errorMessage(err) }));
      return json({ ok: false, code: "stripe_unavailable", error: "Stripe could not make the new price. Nothing was saved; try again." }, 502);
    }
  }

  if (vState && v?.ok) {
    const s = v.section;
    const patch = {
      voucher_prices_cents: s.prices,
      small_bonus_bps: s.bonus_bps.voucher_200,
      medium_bonus_bps: s.bonus_bps.voucher_1000,
      big_bonus_bps: s.bonus_bps.voucher_5000,
      // Welcome is off sale (MESITA-6212); its bonus only keeps the ladder.
      welcome_bonus_bps: Math.max(vState.rates.welcome_bonus_bps, s.bonus_bps.voucher_200),
      updated_at: now,
      updated_by: by,
    };
    const { data, error } = await writeVoucherPricingRow(ctx.admin, patch, vState.updatedAt);
    if (error) return error.code === "23514" ? bad("These voucher prices or bonuses break a rule. Reload and try again.") : internal("cashback_defaults", error.message);
    if (!data) return conflict("The voucher prices");
    answer.vouchers = s;
    answer.voucher_stamp = voucherStamp(s);
    console.log("[admin-pricing-save] vouchers", JSON.stringify({ prices: s.prices, bonus_bps: s.bonus_bps, by }));
  }

  if (pState && p?.ok) {
    const patch: Record<string, unknown> = { updated_at: now, updated_by: by };
    for (const k of p.changed) patch[k] = p.prices[k];
    const q = pState.updatedAt
      ? ctx.admin.from("platform_prices").update(patch).eq("id", true).eq("updated_at", pState.updatedAt)
      : ctx.admin.from("platform_prices").upsert({ id: true, ...p.prices, ...patch }, { onConflict: "id" });
    const { data, error } = await q.select("updated_at").maybeSingle();
    if (error) return error.code === "23514" ? bad("These prices break a rule. Reload and try again.") : internal("platform_prices", error.message);
    if (!data) return conflict("The place and Premier prices");
    answer.platform = p.prices;
    answer.platform_stamp = platformStamp(p.prices);
    console.log("[admin-pricing-save] platform", JSON.stringify({ changed: p.changed, prices: p.prices, by }));
    // The price is saved; its Stripe Price is stored next. Should this write
    // fail, a Checkout finds no Price for the saved amount and refuses with
    // 503 not_configured until the next save (fail closed).
    try {
      await storeCatalogPrices(ctx.admin, catalog, by);
    } catch (err) {
      return internal("platform_stripe_prices", err);
    }
    answer.stripe_prices = Object.fromEntries(catalog.map((c) => [c.priceKey, { price_id: c.priceId, product_id: c.productId, unit_amount_cents: c.unitAmountCents }]));
    answer.stripe_livemode = pay.livemode;
    console.log("[admin-pricing-save] stripe_prices", JSON.stringify({ livemode: pay.livemode, prices: catalog.map((c) => [c.priceKey, c.priceId, c.unitAmountCents, STRIPE_CATALOG[c.priceKey].lookupKey]) }));
  }
  return json(answer);
}
