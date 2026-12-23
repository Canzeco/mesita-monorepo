// Starting a paid add (MESITA-5180): the checks, the reuse of an open row, the
// Checkout, and the free create's door. The machine's map is in
// place-create-payment.ts.

import { type PlatformPrices, platformPricesFrom, premierPackCentsFor } from "../pricing/platform-prices.ts";
import { type CatalogPrice, type CatalogRead, keyNotConfigured } from "../pricing/stripe-catalog.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { isPlaceBuilding, isPlaceOpenable } from "./place-state.ts";
import { MIN_CHARGE_CENTS } from "../wallet/money.ts";
import {
  discountedLines,
  partnerAnswerFields,
  partnerCodeSent,
  partnerPrice,
  startCodeRefusal,
  type StartPartnerCode,
} from "../partners/code.ts";
import {
  logEvent,
  type OpenArgs,
  PLACE_CREATE_CURRENCY,
  type PlaceCreateDb,
  placeCreateParts,
  type PlaceCreateRow,
  type PlaceDeps,
  type PlanTier,
  stepCommission,
} from "./place-create-row.ts";
import {
  checkoutKey,
  type CheckoutLook,
  checkoutLookKey,
  placeCreateCheckoutParams,
  readPlaceCreateSession,
  returnUrls,
  sessionExpiresSec,
  withCheckoutLook,
} from "./place-create-session.ts";
import { cancelOpen, expireOpen, markPaid } from "./place-create-moves.ts";

// ── Starting a paid add ──────────────────────────────────────────────────

export type StartAnswer =
  | { status: number; body: Record<string, unknown> };

export type StartDeps = {
  db: PlaceCreateDb;
  places: Pick<PlaceDeps, "findPlace">;
  /** null when Stripe has no key for this mode. */
  stripe: StripeCall | null;
  livemode: boolean;
  /** The payer's Stripe Customer; an anonymous start answers null (MESITA-6612). */
  ensureCustomer: () => Promise<string | null>;
  /** The start's own check of a sent partner code (code.ts
   *  partnerCodeForStart); absent, a sent code is not available. */
  checkPartnerCode?: (raw: unknown) => Promise<StartPartnerCode>;
  config: {
    createOnOpen: boolean;
    paid: boolean;
    /** The seed's price to add a place, when `prices` is absent. */
    priceCents: number;
    startsPerIpHour: number;
    /** The `genesis_premier_plans` flag. The add sells the place with or
     *  without Premier whatever it says (MESITA-6697). */
    plansOn: boolean;
  };
  /** The keyed hash of the caller's address (the door refuses a call with none). */
  ipKey: string;
  /** May this guest add this place? The consumer-create verdict the preview
   *  uses (MESITA-6184), read before any row or Checkout: a refusal answer to
   *  send back, or null when the add may go on. Absent: not asked. */
  checkAddable?: (googlePlaceId: string) => Promise<StartAnswer | { country: string | null; look?: Omit<CheckoutLook, "language"> } | null>;
  /** MESITA-6612: the anonymous door takes the address's start slot
   *  (startsPerIpHour) before `checkAddable`'s paid Google read, whatever the
   *  verdict, so a refused start still spends one and an address over the
   *  limit makes no Google call; `openAndCheckout` then takes none. Absent
   *  (the signed doors): the slot is taken once per fresh row, as before. */
  addressSlotFirst?: boolean;
  /** MESITA-6354: Admin › Pricing's prices, one per product in every
   *  country (MESITA-6388); absent, the seed. */
  prices?: PlatformPrices;
  /** MESITA-6460: the stored Stripe Price of "Mesita Standard" for the
   *  saved price, read after the key check. A missing or stale one (or a
   *  failed read) still opens the Checkout at the saved amount: price_data on
   *  the stale row's Product, or an inline product_data line, with a
   *  `catalog_price_missing` warning naming the price_key. Absent: the line
   *  names itself. */
  catalog?: (placeCents: number) => Promise<CatalogRead>;
  /** MESITA-6460: the env var that fixes a missing Stripe key (named in the
   *  503 not_configured). Absent: 503 stripe_unavailable. */
  stripeKeyVar?: string;
  nowMs: number;
};

type StartInput = {
  /** null: the guest web's anonymous add (MESITA-6612). */
  consumerId: string | null;
  googlePlaceId: string;
  name: string | null;
  returnUrl: string;
  /** The plan bought with the place; missing is 0, the place only. */
  plan?: PlanTier;
  /** MESITA-5752: the `partner_code` the body sent, unchecked. */
  partnerCode?: unknown;
  /** MESITA-6630: set only by startAnonymousPlaceCreateCheckout; with
   *  consumerId null it marks the row anonymous. */
  anonymous?: true;
  /** MESITA-7534: the site's language, for Stripe's page. */
  language?: "en" | "es" | null;
};

/** The start once its code was checked: the stored code, or null; and the
 *  stored "Mesita Standard" Price the place line charges (MESITA-6460). */
type CheckedInput = StartInput & {
  code: string | null;
  standard?: CatalogPrice;
  /** MESITA-7534: the place's facts for Stripe's page; absent: the plain one. */
  look?: CheckoutLook;
};

/** The start's success answer for a row: its total, and its plan when it has one. */
function startBody(row: PlaceCreateRow, url: string): Record<string, unknown> {
  const body: Record<string, unknown> = { ok: true, url, row_id: row.id, amount_cents: row.amount_cents, currency: "usd" };
  if ((row.plan_tier ?? 0) > 0) {
    body.plan = row.plan_tier;
    body.place_cents = row.place_amount_cents;
    body.plan_cents = row.plan_amount_cents;
  }
  if (row.partner_code && row.list_amount_cents != null) {
    Object.assign(body, partnerAnswerFields({ status: "ok", code: row.partner_code }, {
      list_cents: row.list_amount_cents,
      discount_cents: row.discount_cents ?? 0,
    }));
  }
  return body;
}

const refuse = (code: string, error: string, status = 200): StartAnswer => ({ status, body: { ok: false, code, error } });
const STRIPE_DOWN = "Payments are not available right now.";

/** A place Mesita holds opens: no Checkout and no row. One it does not list
 *  (paused, archived) is not opened (MESITA-6182), and the guest is told why. */
export function heldPlaceAnswer(found: { id: string; slug: string; state?: string }): StartAnswer {
  if (found.state !== undefined && !isPlaceOpenable(found.state)) {
    return refuse("place_not_listed", "This place isn't available on Mesita right now.");
  }
  const place = isPlaceBuilding(found.state)
    ? { id: found.id, slug: found.slug, building: true }
    : { id: found.id, slug: found.slug };
  return { status: 200, body: { ok: true, exists: true, place } };
}

/** consumer-place-create-start, past auth and parsing. */
export async function startPlaceCreate(deps: StartDeps, raw: StartInput): Promise<StartAnswer> {
  const { config } = deps;
  const input: CheckedInput = { ...raw, code: null };
  if (!config.createOnOpen) return refuse("create_off", "Adding places to Mesita is off right now.");

  // F4: a place Mesita holds opens, no Checkout and no row.
  const found = await deps.places.findPlace(input.googlePlaceId);
  if (found) return heldPlaceAnswer(found);
  if (!config.paid) return refuse("free_mode", "Adding this place is free right now.");
  const plan = input.plan ?? 0;
  // MESITA-6612: an anonymous add (the guest web, no sign-in) names no payer.
  // MESITA-6756 (Pato: "you can add premier without [signing in], it's
  // okey"): it may buy Premier with the place; the plan is granted with no
  // payer (premier_add_days by "", payer_id null). Since MESITA-6759 a
  // referral code works there too.
  // MESITA-6697 (Pato, 2026-12-11): the add always offers "Add place" and
  // "Add place with Premier", whatever `genesis_premier_plans` says. A code
  // works on both and takes 20% off the whole payment (MESITA-6759, Pato:
  // "the referral code works for create too").

  const stripe = deps.stripe;
  if (!stripe) {
    if (deps.stripeKeyVar) {
      logEvent("not_configured", { env_var: deps.stripeKeyVar }, "error");
      return { status: 503, body: keyNotConfigured(deps.stripeKeyVar) };
    }
    return refuse("stripe_unavailable", STRIPE_DOWN, 503);
  }

  // The anonymous door spends its address slot first, before the code is
  // looked up (so codes cannot be tried without end) and before Google.
  if (deps.addressSlotFirst && !(await deps.db.ipTake(deps.ipKey, config.startsPerIpHour))) {
    logEvent("slow_down", { consumer_id: input.consumerId, before: "google_read" });
    return refuse("slow_down", "Too many tries. Try again in an hour.");
  }
  // The partner code (MESITA-5752), checked here again: a refused one stops
  // the start, never a silent full price.
  let code: StartPartnerCode = { status: "none" };
  if (partnerCodeSent(raw.partnerCode)) {
    try {
      code = deps.checkPartnerCode ? await deps.checkPartnerCode(raw.partnerCode) : { status: "not_available" };
    } catch (err) {
      logEvent("partner_code_failed", { consumer_id: input.consumerId, error: String(err) }, "error");
      return refuse("partner_code_unavailable", "The code could not be checked. Try again.", 503);
    }
  }
  // A refused code, or one sent while partner codes are off
  // (partner_codes_off, MESITA-5894): nothing opens, never the list price
  // behind the discounted button.
  const codeRefused = startCodeRefusal(code);
  if (codeRefused) {
    logEvent("partner_code_refused", { consumer_id: input.consumerId, code: String(codeRefused.code) });
    return { status: 200, body: codeRefused };
  }
  if (code.status === "ok") input.code = code.code;

  // The place must be addable before any row opens or Stripe is asked: the
  // same verdict the preview shows (MESITA-6184). Its read names the place's
  // country, logged with the charge; the price is the same in every country
  // (MESITA-6388).
  let country: string | null = null;
  if (deps.checkAddable) {
    const addable = await deps.checkAddable(input.googlePlaceId);
    if (addable && "status" in addable) return addable;
    country = addable?.country ?? null;
    if (addable?.look) input.look = { ...addable.look, language: input.language ?? null };
  }
  // The server prices both parts; the client only names the plan. A code
  // takes its share off the whole payment, spread over its lines
  // (MESITA-6759).
  const prices = deps.prices ?? platformPricesFrom({ place_create_cents: { default: config.priceCents } });
  const parts = placeCreateParts(prices.place_create_cents.default, plan, premierPackCentsFor(prices));
  // MESITA-6460: the place line charges the Stripe Price Admin › Pricing's
  // save stored for this price. None yet, or one for another amount, must not
  // stop a paid add that worked before the catalog: the line charges the
  // saved amount as price_data (on the stale row's Product, else an inline
  // one) and one warning names the price_key until Admin › Pricing saves it.
  if (deps.catalog) {
    let read: CatalogRead | null = null;
    try {
      read = await deps.catalog(prices.place_create_cents.default);
    } catch (err) {
      logEvent("catalog_price_missing", { price_key: "place_create_cents", why: "read_failed", error: String(err) }, "warn");
    }
    if (read && !read.ok) {
      logEvent("catalog_price_missing", { price_key: read.body.price_key, why: read.stale ? "stale" : "none" }, "warn");
    }
    input.standard = read ? (read.ok ? read.price : read.stale) : undefined;
  }
  const price = partnerPrice(parts.totalCents, input.code);
  // MESITA-6375: the place's country, and what the add charges.
  logEvent("place_create_priced", {
    consumer_id: input.consumerId,
    google_place_id: input.googlePlaceId,
    country,
    plan,
    place_cents: parts.placeCents,
    plan_cents: parts.planCents,
    charge_cents: price.charge_cents,
  });
  const [placeCharge, planCharge] = plan === 0
    ? [price.charge_cents, 0]
    : discountedLines([parts.placeCents, parts.planCents], price.discount_cents);
  if (input.code && price.charge_cents < MIN_CHARGE_CENTS[PLACE_CREATE_CURRENCY]) {
    return refuse("below_minimum", "This amount is below Stripe's minimum charge.");
  }
  const openArgs: OpenArgs = {
    consumerId: input.consumerId,
    googlePlaceId: input.googlePlaceId,
    name: input.name,
    amountCents: price.charge_cents,
    livemode: deps.livemode,
    planTier: plan,
    placeCents: placeCharge,
    planCents: planCharge,
    ...(input.code ? { partnerCode: input.code, listCents: price.list_cents, discountCents: price.discount_cents } : {}),
    // MESITA-6630: only the anonymous door, and only with no payer, marks the row.
    ...(input.anonymous && input.consumerId === null ? { anonymous: true as const } : {}),
  };
  return await openAndCheckout(deps, stripe, openArgs, input);
}

async function openAndCheckout(deps: StartDeps, stripe: StripeCall, openArgs: OpenArgs, input: CheckedInput): Promise<StartAnswer> {
  const { db } = deps;
  let opened = await db.open(openArgs);
  // A reused row is kept only while its own Checkout still takes payment.
  for (let pass = 0; pass < 2 && opened.outcome === "reused"; pass++) {
    const row = opened.row;
    const reuse = await reuseOpen(deps, stripe, row, input);
    if (reuse) return reuse;
    opened = await db.open(openArgs);
  }
  if (opened.outcome === "too_many") {
    return refuse("too_many_open", "You have 3 adds waiting for payment. Finish or cancel one first.");
  }
  if (opened.outcome === "reused") return refuse("stripe_unavailable", STRIPE_DOWN, 503);

  // A fresh row that cannot go on closes: no row stays open, no Checkout exists.
  const closeFresh = async () => {
    try {
      await db.move(opened.row.id, { status: "open", checkout_session_id: null }, { status: "expired" });
    } catch (err) {
      logEvent("expire_row_failed", { row_id: opened.row.id, error: String(err) }, "error");
    }
  };

  // Ten starts per hour per address, across accounts (CEO voice fix). Spent
  // here, once per fresh row, just before a Checkout session is created: a
  // reused row or a refused start takes none (MESITA-6184).
  // The anonymous door (addressSlotFirst) took its slot before the Google read.
  if (!deps.addressSlotFirst && !(await db.ipTake(deps.ipKey, deps.config.startsPerIpHour))) {
    await closeFresh();
    logEvent("slow_down", { consumer_id: input.consumerId });
    return refuse("slow_down", "Too many tries. Try again in an hour.");
  }

  return await openCheckout(deps, stripe, opened.row, input);
}

/** A second start for a place with an open row: its own session if Stripe
 *  still takes it, the return screen if it was paid meanwhile, or null after
 *  expiring it (the caller opens a fresh row). M4: the row's own amount. A
 *  row opened for another plan is closed first (MESITA-5712). */
async function reuseOpen(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  input: CheckedInput,
): Promise<StartAnswer | null> {
  const back = returnUrls(input.returnUrl, row.id).success;
  const ok = (url: string): StartAnswer => ({ status: 200, body: startBody(row, url) });
  // Another plan, or another code (or a code now and none then): the open
  // row's price is not this start's, so it closes first.
  if (
    (row.plan_tier ?? 0) !== (input.plan ?? 0) || (row.partner_code ?? null) !== input.code
  ) {
    return await closeForPlanChange(deps, stripe, row, back);
  }
  if (!row.checkout_session_id) {
    // Another start is opening this row's Checkout right now: the same
    // idempotency key and parameters give back the same session.
    if (deps.nowMs - Date.parse(row.created_at) < 60_000) return await openCheckout(deps, stripe, row, input);
    await expireOpen(deps.db, row);
    return null;
  }
  const read = await readPlaceCreateSession(stripe, row);
  if (read.kind === "pending" && read.open && read.url) return ok(read.url);
  if (read.kind === "paid") {
    // MESITA-5935: the commission is recorded here too, as settleOpen does,
    // so the cron is not its only path.
    const moved = await markPaid(deps.db, row, read);
    await stepCommission(deps.db, stripe, moved);
    return ok(back);
  }
  if (read.kind === "pending") return ok(back); // complete, payment settling (M1)
  if (read.kind === "mismatch") {
    logEvent("session_mismatch", { row_id: row.id, why: read.why }, "error");
    return ok(back);
  }
  await expireOpen(deps.db, row);
  return null;
}

/** The guest picked another plan than the open row's: its Checkout and the
 *  row expire, and the caller opens a fresh row at the new plan's price. A
 *  session paid meanwhile moves the row to paid and answers its return
 *  screen; the old plan is what was paid for. A row with no session yet is
 *  expired only while it still names none, so no live Checkout is ever left
 *  on an expired row. When Stripe would not close a session that is still
 *  open and unpaid (a transient failure), the answer is 503
 *  stripe_unavailable: the guest tries again, never lands on the old row's
 *  waiting screen (MESITA-5893). */
async function closeForPlanChange(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  back: string,
): Promise<StartAnswer | null> {
  let cur = row;
  if (!cur.checkout_session_id) {
    const moved = await deps.db.move(cur.id, { status: "open", checkout_session_id: null }, { status: "expired" });
    if (moved) {
      logEvent("expired", { row_id: cur.id, why: "plan_changed" });
      return null;
    }
    const now = await deps.db.get(cur.id);
    if (!now || now.status === "expired") return null;
    if (now.status !== "open" || !now.checkout_session_id) return { status: 200, body: startBody(now, back) };
    cur = now;
  }
  const after = await cancelOpen(deps.db, stripe, cur, deps.nowMs);
  if (after.status === "expired") {
    logEvent("expired", { row_id: cur.id, why: "plan_changed" });
    return null;
  }
  // Still open and unpaid: Stripe would not close it this time.
  if (after.status === "open") {
    logEvent("plan_change_blocked", { row_id: cur.id, why: "expire_failed" }, "error");
    return refuse("stripe_unavailable", STRIPE_DOWN, 503);
  }
  // Paid meanwhile: the guest sees that row.
  return { status: 200, body: startBody(after, back) };
}

async function openCheckout(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  input: CheckedInput,
): Promise<StartAnswer> {
  let sessionId = "";
  try {
    const customer = await deps.ensureCustomer();
    const params = placeCreateCheckoutParams({ customer, row, returnUrl: input.returnUrl, standard: input.standard });
    const openPlain = () => stripe("POST", "checkout/sessions", params, { idempotencyKey: checkoutKey(row.id) });
    const dressed = input.look ? withCheckoutLook(params, row, input.look) : null;
    const session = dressed
      ? await stripe("POST", "checkout/sessions", dressed, { idempotencyKey: checkoutLookKey(row.id, dressed) }).catch((err) => {
        // MESITA-7534: looks never stop a payment. A body Stripe refuses (400)
        // made no session, so the plain Checkout opens at the same amount.
        if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
        logEvent("checkout_look_refused", { row_id: row.id, error: err.message }, "error");
        return openPlain();
      })
      : await openPlain();
    sessionId = String(session.id ?? "");
    const url = typeof session.url === "string" ? session.url : "";
    if (!sessionId || !url) throw new Error("checkout: no id or url");
    if (row.checkout_session_id === sessionId) return { status: 200, body: startBody(row, url) };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const set = await deps.db.move(row.id, { status: "open", checkout_session_id: null }, {
          checkout_session_id: sessionId,
          expires_at: new Date(sessionExpiresSec(row) * 1000).toISOString(),
        });
        const now = set ?? (await deps.db.get(row.id));
        if (now && now.status === "open" && now.checkout_session_id === sessionId) {
          if (set) {
            logEvent("started", { row_id: row.id, amount_cents: row.amount_cents, plan_tier: row.plan_tier ?? 0, livemode: row.livemode });
          }
          return { status: 200, body: startBody(row, url) };
        }
        if (now && now.status === "open" && now.checkout_session_id) {
          // A concurrent start stored its own session first: that one is the
          // row's; ours is closed below and the guest gets the row's.
          const theirs = await readPlaceCreateSession(stripe, now);
          try {
            await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
          } catch (err) {
            logEvent("expire_failed", { row_id: row.id, session_id: sessionId, error: String(err) }, "error");
          }
          const theirUrl = theirs.kind === "pending" && theirs.open && theirs.url
            ? theirs.url
            : returnUrls(input.returnUrl, row.id).success;
          return { status: 200, body: startBody(now, theirUrl) };
        }
        break;
      } catch (err) {
        logEvent("session_write_failed", { row_id: row.id, attempt: attempt + 1, error: String(err) }, "error");
      }
    }
    // Nobody can settle a session the row doesn't name: close it.
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      logEvent("expire_failed", { row_id: row.id, session_id: sessionId, error: String(err) }, "error");
    }
  } catch (err) {
    logEvent("checkout_failed", { row_id: row.id, error: String(err) }, "error");
  }
  try {
    // Only a row no session was stored on: a concurrent start's live
    // Checkout on the same row is left alone.
    await deps.db.move(row.id, { status: "open", checkout_session_id: null }, { status: "expired" });
  } catch (err) {
    logEvent("expire_row_failed", { row_id: row.id, error: String(err) }, "error");
  }
  return refuse("stripe_unavailable", "Couldn't open checkout. Try again.", 503);
}

// ── The free create's door (C1) ──────────────────────────────────────────

/** consumer-place-create's answer for a NEW google_place_id while
 *  Creation charges: 402 with the price, nothing spent; null when free. */
export function paymentRequired(config: { paid: boolean; priceCents: number }): StartAnswer | null {
  if (!config.paid) return null;
  return {
    status: 402,
    body: {
      ok: false,
      code: "payment_required",
      error: "Adding a place to Mesita is paid.",
      price_cents: config.priceCents,
      currency: PLACE_CREATE_CURRENCY,
    },
  };
}

// ── The caller's address ─────────────────────────────────────────────────

/** The client address as the platform's edge saw it (probed
 *  live, MESITA-3535: cf-connecting-ip, then x-real-ip; x-forwarded-for is
 *  whatever the client wrote, so it is never read). */
export function clientIp(headers: Headers): string {
  // "unknown" means the edge named no address: callers refuse it instead of
  // sharing one bucket among everyone without one (MESITA-6184).
  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

/** A keyed hash of the address, so place_create_ip_hits never holds it in clear. */
export async function ipKeyOf(serviceKey: string, ip: string): Promise<string> {
  const keyBytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`place-create-ip:${serviceKey}`)),
  );
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}
