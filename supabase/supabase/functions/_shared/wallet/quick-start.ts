// Starting a Quick Checkout purchase (MESITA-8110): a visitor with no account
// taps one voucher on mesita.ai and pays on Stripe's own page, on the place's
// connected account. consumer-voucher-quick-start is the thin door; this file
// is everything past its body, so a test can drive it with a fake database
// and a fake Stripe.
//
// The order matters. Nothing is written, no limit slot is taken and Stripe is
// not asked until the flag, the place, the email sender, the offer and the
// price have all passed. The purchase and its link are written together
// before Stripe hears of it, and the visitor gets Stripe's address only after
// its session is stored: a payment always has a purchase, and a purchase
// always has a link.
//
// The link's key and the browser's secret never go to Stripe or to a log.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAccount } from "../business/payments.ts";
import { capabilityOn, capabilityRefusal } from "../core/capabilities.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { isUuid } from "../core/input.ts";
import { limitGiveBack, type LimitSubject, limitTake } from "../core/limits.ts";
import { quickCheckoutOn } from "../core/web-places.ts";
import { CHECKOUT_BRANDING, checkoutImages } from "../integrations/stripe/checkout-look.ts";
import { emailReady } from "../integrations/email/email.ts";
import {
  isAllowedReturnUrl,
  isStripeRefusal,
  paymentsLivemode,
  paymentsStripeKey,
  type StripeCall,
  stripeClient,
  stripeErrorCode,
} from "../integrations/stripe/stripe.ts";
import { chargeFeeParams, collectSwitchFor, saleSplit } from "./fee.ts";
import type { MoneyCode } from "./money-codes.ts";
import { readMoneyConfig } from "./money-config.ts";
import { toStripeAmount } from "./money.ts";
import { purchaseStore } from "./purchase-pi.ts";
import { failOpeningPurchase, openPurchaseSession } from "./purchases.ts";
import { QUICK, settleQuick } from "./quick-settle.ts";
import { hashBrowserKey, isVoucherKey, newVoucherKey } from "./voucher-link.ts";
import { readPlaceCreditTerms } from "./voucher-limit.ts";
import { buyRefusal, openRefusal, priceChanged, voucherMetadata } from "./voucher-open.ts";
import { offerLines, voucherName, voucherOffer } from "./vouchers.ts";
import { readVoucherPlace, type VoucherPlace } from "./wallet.ts";

/** Stripe's page closes this long after the purchase opened (Stripe's own
 *  floor is 30 minutes), inside the window the place's room is held for. */
const CHECKOUT_MINUTES = 31;
const PAY_WINDOW_MINUTES = 35;
/** Past this, a retry of a create would ask for less than Stripe's floor. */
const CREATE_AGAIN_MS = 60_000;
/** Unpaid purchases at one place: in all, and from one address. Guests on a
 *  restaurant's Wi-Fi share one address, so it is more than one table needs. */
const MAX_OPEN = 10;
const MAX_OPEN_ADDRESS = 6;
const START_LIMIT = "quick_checkout_starts_per_address_hour";

export const QUICK_VOUCHERS = ["voucher_200", "voucher_1000"] as const;
type QuickVoucher = (typeof QUICK_VOUCHERS)[number];
const SOURCES = ["google", "instagram", "qr"];

export type QuickDoorDeps = {
  admin: SupabaseClient;
  /** Seals the link's key: the service key. */
  secret: string;
  /** Null when payments are not configured. */
  stripe: StripeCall | null;
  livemode: boolean;
  mailReady: boolean;
  now: () => number;
};

/** The real deps of every Quick Checkout door. */
export function quickDoor(ctx: { admin: SupabaseClient; env: { serviceKey: string } }): QuickDoorDeps {
  const key = paymentsStripeKey();
  return {
    admin: ctx.admin,
    secret: ctx.env.serviceKey,
    stripe: key ? stripeClient(key) : null,
    livemode: paymentsLivemode(),
    mailReady: emailReady(),
    now: () => Date.now(),
  };
}

/** True when a visitor may start a purchase at this place now. */
export async function quickCheckoutOpen(admin: SupabaseClient, placeId: string): Promise<boolean> {
  return emailReady() && await quickCheckoutOn(admin, placeId) && await capabilityOn(admin, "payments");
}

type StartInput = {
  placeId: string;
  voucher: QuickVoucher;
  expected: { price_cents: number; credit_cents: number };
  requestId: string;
  browserKey: string;
  language: "es" | "en";
  source: string | null;
  returnUrl: string;
};

type QuickPurchase = {
  id: string;
  place_id: string;
  status: string;
  paid_at: string | null;
  voucher: QuickVoucher;
  amount_cents: number;
  bonus_cents: number;
  currency: string;
  livemode: boolean;
  stripe_account_id: string;
  stripe_checkout_session_id: string | null;
  application_fee_cents: number | null;
  fee_collected: string | null;
  created_at: string;
};
const COLUMNS =
  "id, place_id, status, paid_at, voucher, amount_cents, bonus_cents, currency, livemode, stripe_account_id, stripe_checkout_session_id, application_fee_cents, fee_collected, created_at";

export function refuse(status: number, code: MoneyCode, error: string, detail: Record<string, unknown> = {}): Response {
  return json({ ok: false, code, error, ...detail }, status);
}

const STRIPE_DOWN = () => refuse(503, "stripe_unavailable", "We couldn't reach the bank. Try again.");
const EXPIRED = () => refuse(409, "expired", "That payment page ended. Start again.");
const REQUEST_USED = () => refuse(409, "request_used", "That request belongs to another purchase. Start again.");

/** The body, or the first field that is wrong. */
function readStart(b: Record<string, unknown>): StartInput | { field: string } {
  if (!isUuid(b.place_id)) return { field: "place_id" };
  if (!QUICK_VOUCHERS.includes(b.voucher as QuickVoucher)) return { field: "voucher" };
  const e = b.expected as Record<string, unknown> | null | undefined;
  if (!Number.isInteger(e?.price_cents) || !Number.isInteger(e?.credit_cents)) return { field: "expected" };
  if (!isUuid(b.request_id)) return { field: "request_id" };
  if (!isVoucherKey(b.browser_key)) return { field: "browser_key" };
  if (b.language !== "es" && b.language !== "en") return { field: "language" };
  if (typeof b.return_url !== "string" || b.return_url.length > 2000 || !isAllowedReturnUrl(b.return_url)) return { field: "return_url" };
  return {
    placeId: b.place_id.toLowerCase(),
    voucher: b.voucher as QuickVoucher,
    expected: { price_cents: e!.price_cents as number, credit_cents: e!.credit_cents as number },
    requestId: b.request_id.toLowerCase(),
    browserKey: b.browser_key,
    language: b.language,
    source: typeof b.source === "string" && SOURCES.includes(b.source) ? b.source : null,
    returnUrl: b.return_url,
  };
}

/** What Stripe is asked for. Exact and pinned by a test: a direct charge on
 *  the place's account, one voucher, cards only, a bank check whenever the
 *  bank can do one, no promotion code, no other currency. Pure. */
export function quickCheckoutParams(
  row: Pick<QuickPurchase, "id" | "place_id" | "voucher" | "amount_cents" | "bonus_cents" | "currency" | "created_at">,
  place: Pick<VoucherPlace, "name" | "photo">,
  input: Pick<StartInput, "language" | "returnUrl">,
  fee: { application_fee_amount?: number },
): Record<string, unknown> {
  const name = voucherName(row.voucher, row.currency, row.amount_cents);
  const metadata = {
    ...voucherMetadata({ purchaseId: row.id, placeId: row.place_id, voucher: row.voucher, currency: row.currency, amountCents: row.amount_cents, bonusCents: row.bonus_cents }),
    mesita_paid_by: QUICK,
  };
  const placeName = (place.name ?? "").trim();
  return {
    mode: "payment",
    payment_method_types: ["card"],
    line_items: [{
      quantity: 1,
      price_data: {
        currency: row.currency,
        unit_amount: toStripeAmount(row.amount_cents, row.currency),
        product_data: { name, ...(placeName ? { description: placeName.slice(0, 200) } : {}), images: checkoutImages(place.photo) },
      },
    }],
    allow_promotion_codes: false,
    adaptive_pricing: { enabled: false },
    payment_method_options: { card: { request_three_d_secure: "any" } },
    expires_at: expiresSec(row),
    locale: input.language === "es" ? "es-419" : "en",
    branding_settings: CHECKOUT_BRANDING,
    success_url: `${new URL(input.returnUrl).origin}/v/ready?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: input.returnUrl,
    metadata,
    payment_intent_data: { metadata, description: (placeName ? `${name} · ${placeName}` : name).slice(0, 250), ...fee },
  };
}

function expiresSec(row: Pick<QuickPurchase, "created_at">): number {
  return Math.floor(Date.parse(row.created_at) / 1000) + CHECKOUT_MINUTES * 60;
}

/** `address` is the visitor's, or null when none was seen; `hashAddress`
 *  keys it, so no address is ever stored. */
export async function startQuick(
  deps: QuickDoorDeps,
  body: Record<string, unknown>,
  address: string | null,
  hashAddress: (address: string) => Promise<LimitSubject>,
): Promise<Response> {
  const { admin } = deps;
  const input = readStart(body);
  if ("field" in input) return refuse(400, "bad_body", `${input.field} is missing or wrong`, { field: input.field });
  const off = await capabilityRefusal(admin, "payments");
  if (off) return off;

  const browser = await hashBrowserKey(input.browserKey);
  const again = await answerSameTap(deps, input, browser);
  if (again) return again;

  if (!(await quickCheckoutOn(admin, input.placeId))) {
    return refuse(404, "not_available", "This place does not sell vouchers here");
  }
  if (!deps.mailReady) return refuse(503, "email_not_ready", "Buying is not available right now. Try later.");
  const { stripe } = deps;
  if (!stripe) return refuse(503, "not_configured", "Payments are not available right now");
  if (!address) return refuse(400, "address_unknown", "We couldn't start the purchase from this connection");

  const placeRes = await readVoucherPlace(admin, input.placeId);
  if (!placeRes.ok) throw new Error(placeRes.error);
  const place = placeRes.place;
  if (!place || place.state !== "active") return refuse(404, "gone", "This place can't sell vouchers");
  const [offer, account] = await Promise.all([voucherOffer(admin, place, null, deps.livemode), readAccount(admin, place.id)]);
  const no = buyRefusal(offer, input.voucher, account);
  if (no) return refuse(no.code === "not_available" ? 404 : no.status, no.code, no.error);
  if (!account) return refuse(409, "no_account", "This place has not connected payments yet");
  const lines = offerLines(offer);
  const changed = priceChanged([{ voucher: input.voucher, qty: 1, expected: input.expected }], lines);
  if (changed) return refuse(409, "price_changed", "Prices here changed. Check the new amounts.", { lines: changed });

  const subject = await hashAddress(address);
  const slot = await limitTake(admin, START_LIMIT, subject, input.requestId);
  if (slot.status === "refused") return refuse(429, "slow_down", "Too many tries from here. Try again later.", { retry_at: slot.retryAt });
  // A limit that could not be read never lets a purchase through.
  if (slot.status === "failed") throw new Error(slot.error);

  let opened = false;
  try {
    await endEarlierPages(deps, stripe, browser);
    const terms = await readPlaceCreditTerms(admin, place.id, deps.livemode);
    const line = offer.catalog[input.voucher];
    const key = await newVoucherKey(deps.secret);
    const { data, error } = await admin.rpc("wallet_quick_open", {
      p_lead: {
        place_id: place.id,
        amount_cents: line.price_cents,
        bonus_cents: line.bonus_cents,
        currency: offer.currency,
        livemode: deps.livemode,
        stripe_account_id: account.stripe_account_id,
        voucher: input.voucher,
        application_fee_cents: saleSplit(line.price_cents, terms.feeBps).fee_cents,
        request_id: input.requestId,
        pay_window_minutes: PAY_WINDOW_MINUTES,
      },
      p_limit_cents: terms.limitCents,
      p_source: input.source,
      p_key_hash: key.hash,
      p_key_sealed: key.sealed,
      p_browser_hash: browser,
      p_address_hash: subject,
      p_language: input.language,
      p_max_open: MAX_OPEN,
      p_max_open_address: MAX_OPEN_ADDRESS,
    });
    if (error) throw new Error(`wallet_quick_open: ${error.message}`);
    const res = data as { ok?: boolean; code?: string; purchase_id?: string } | null;
    if (!res?.ok) {
      switch (res?.code) {
        // The same tap twice at the same moment: the other one opened it.
        case "duplicate":
          opened = true;
          return (await answerSameTap(deps, input, browser)) ?? REQUEST_USED();
        case "request_used":
          return REQUEST_USED();
        case "address_busy":
          return refuse(429, "address_busy", "Too many purchases were left unfinished from this connection. Try again in a few minutes.");
        case "quick_busy":
          return refuse(409, "quick_busy", "Too many people are buying here right now. Try again in a few minutes.");
      }
      const known = openRefusal(res ?? {}, { currency: offer.currency, voucher: input.voucher, lines });
      if (!known) throw new Error(`wallet_quick_open: ${res?.code ?? "unknown"}`);
      return refuse(known.status, known.code, known.error, known.detail);
    }
    opened = true;
    const row = await readPurchase(admin, "id", res.purchase_id as string);
    if (!row) throw new Error("wallet_quick_open: the purchase is not there");
    return await openCheckout(deps, stripe, row, place, input);
  } finally {
    // Only a purchase costs a slot.
    if (!opened) {
      const back = await limitGiveBack(admin, START_LIMIT, subject, input.requestId);
      if (!back.ok) console.error("[quick-start] limit_give_back", back.error);
    }
  }
}

async function readPurchase(admin: SupabaseClient, by: "id" | "request_id", value: string): Promise<QuickPurchase | null> {
  const { data, error } = await admin.from("wallet_purchases").select(COLUMNS).eq(by, value).eq("paid_by", QUICK).maybeSingle();
  if (error) throw new Error(`quick_purchase_read: ${error.message}`);
  return (data as QuickPurchase | null) ?? null;
}

/** The same tap again (a lost answer, a reload): its own purchase, whatever
 *  the switches say now, and no new slot. Null when the tap is new. */
async function answerSameTap(deps: QuickDoorDeps, input: StartInput, browser: string): Promise<Response | null> {
  const { admin, stripe } = deps;
  const row = await readPurchase(admin, "request_id", input.requestId);
  if (!row) return null;
  const { data: link, error } = await admin.from("voucher_links").select("browser_hash").eq("purchase_id", row.id).maybeSingle();
  if (error) throw new Error(`voucher_link_read: ${error.message}`);
  if (
    (link as { browser_hash: string } | null)?.browser_hash !== browser ||
    row.place_id !== input.placeId || row.voucher !== input.voucher || row.livemode !== deps.livemode
  ) return REQUEST_USED();

  const sessionId = row.stripe_checkout_session_id;
  const paid = () => refuse(409, "already_paid", "You already paid for this one.", { session_id: sessionId });
  if (row.paid_at) return paid();
  if (row.status === "failed" || row.status === "expired") return EXPIRED();
  if (!stripe) return refuse(503, "not_configured", "Payments are not available right now");
  if (!sessionId) {
    const placeRes = await readVoucherPlace(admin, row.place_id);
    if (!placeRes.ok) throw new Error(placeRes.error);
    return placeRes.place ? await openCheckout(deps, stripe, row, placeRes.place, input) : refuse(404, "gone", "This place can't sell vouchers");
  }
  try {
    const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`, undefined, { stripeAccount: row.stripe_account_id });
    if (session.status === "open" && typeof session.url === "string") return startAnswer(row, session.url, sessionId);
    return await settleQuick(deps as QuickDoorDeps & { stripe: StripeCall }, row.id) === "expired" ? EXPIRED() : paid();
  } catch (err) {
    console.error("[quick-start] same_tap", JSON.stringify({ purchase_id: row.id, error: errorMessage(err) }));
    return STRIPE_DOWN();
  }
}

/** This browser's unfinished pages are closed before a new one opens, so one
 *  visitor holds the place's room once. The settle step says how each one
 *  ended: one that was paid meanwhile is credited and kept. */
async function endEarlierPages(deps: QuickDoorDeps, stripe: StripeCall, browser: string): Promise<void> {
  const { data, error } = await deps.admin.from("wallet_purchases")
    .select("id, stripe_account_id, stripe_checkout_session_id, voucher_links!inner(browser_hash)")
    .eq("voucher_links.browser_hash", browser).eq("paid_by", QUICK).eq("status", "open").eq("livemode", deps.livemode)
    .order("created_at", { ascending: false }).limit(5);
  if (error) throw new Error(`quick_earlier_read: ${error.message}`);
  for (const p of (data ?? []) as unknown as Array<{ id: string; stripe_account_id: string; stripe_checkout_session_id: string | null }>) {
    if (!p.stripe_checkout_session_id) continue;
    try {
      await expireSession(stripe, p.stripe_account_id, p.stripe_checkout_session_id);
      await settleQuick({ ...deps, stripe }, p.id);
    } catch (err) {
      // It ends by itself in minutes; the place's own limits still hold.
      console.error("[quick-start] earlier_page", JSON.stringify({ purchase_id: p.id, error: errorMessage(err) }));
    }
  }
}

/** A session that already ended or was paid refuses, and that is an answer. */
async function expireSession(stripe: StripeCall, account: string, sessionId: string): Promise<void> {
  try {
    await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {}, { stripeAccount: account });
  } catch (err) {
    if (!isStripeRefusal(err)) throw err;
  }
}

/** Makes the purchase's Checkout, or finds the one already made: the
 *  idempotency key is the purchase. */
async function openCheckout(deps: QuickDoorDeps, stripe: StripeCall, row: QuickPurchase, place: VoucherPlace, input: StartInput): Promise<Response> {
  const { admin } = deps;
  const collect = collectSwitchFor(row.voucher, await readMoneyConfig(admin));
  const fee = await chargeFeeParams(purchaseStore(admin), row.id, [row], { collect, currency: row.currency });

  let session: Record<string, unknown>;
  try {
    session = await stripe("POST", "checkout/sessions", quickCheckoutParams(row, place, input, fee), {
      stripeAccount: row.stripe_account_id,
      idempotencyKey: `voucher-quick:${row.id}`,
    });
  } catch (err) {
    console.error("[quick-start] checkout_failed", JSON.stringify({ purchase_id: row.id, code: stripeErrorCode(err) }));
    // Only Stripe's verdict that nothing was made ends the purchase. A
    // timeout, a rate limit or a clash with this same request's twin may hide
    // a page that is open, so the row waits for the retry.
    if (!isStripeRefusal(err) || err.httpStatus === 429) return STRIPE_DOWN();
    if (err.type === "idempotency_error") return REQUEST_USED();
    await endUnopened(admin, row.id, stripeErrorCode(err));
    return deps.now() - Date.parse(row.created_at) > CREATE_AGAIN_MS
      ? EXPIRED()
      : refuse(502, "checkout_failed", "The payment page didn't open. Nothing was charged.");
  }
  const { id, url } = session as { id?: unknown; url?: unknown };
  if (typeof id !== "string" || typeof url !== "string") {
    console.error("[quick-start] session_shape", JSON.stringify({ purchase_id: row.id }));
    return STRIPE_DOWN();
  }
  if (await storeSession(admin, row.id, id)) return startAnswer(row, url, id);

  // Nobody gets the address of a page whose purchase does not name it.
  console.error("[quick-start] session_not_stored", JSON.stringify({ purchase_id: row.id }));
  await expireSession(stripe, row.stripe_account_id, id).catch((err) => console.error("[quick-start] expire", errorMessage(err)));
  await endUnopened(admin, row.id, "session_not_stored");
  return STRIPE_DOWN();
}

/** True when the purchase names this session, also when a twin stored it. */
async function storeSession(admin: SupabaseClient, id: string, sessionId: string): Promise<boolean> {
  const { data, error } = await openPurchaseSession(admin, id, sessionId);
  if (error) {
    console.error("[quick-start] session_store", error.message);
    return false;
  }
  if (Array.isArray(data) && data.length === 1) return true;
  return (await readPurchase(admin, "id", id))?.stripe_checkout_session_id === sessionId;
}

async function endUnopened(admin: SupabaseClient, id: string, code: string): Promise<void> {
  const { error } = await failOpeningPurchase(admin, id, code);
  if (error) console.error("[quick-start] release", error.message);
}

function startAnswer(row: QuickPurchase, url: string, sessionId: string): Response {
  console.log("[quick-start]", JSON.stringify({ outcome: "open", purchase_id: row.id, place_id: row.place_id, voucher: row.voucher }));
  return json({
    ok: true,
    url,
    session_id: sessionId,
    expires_at: new Date(expiresSec(row) * 1000).toISOString(),
    voucher: row.voucher,
    currency: row.currency,
    price_cents: row.amount_cents,
    bonus_cents: row.bonus_cents,
    credit_cents: row.amount_cents + row.bonus_cents,
    test_mode: !row.livemode,
  });
}
