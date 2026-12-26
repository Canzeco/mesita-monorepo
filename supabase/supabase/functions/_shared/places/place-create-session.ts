// The paid add's Stripe Checkout (MESITA-5180, MESITA-7025 split it out of
// place-create-payment.ts): the session's parameters, the idempotency keys of
// every Stripe call a row makes, and what a session says about its row.

import { type CatalogPrice, planCheckoutMetadata } from "../pricing/stripe-catalog.ts";
import { CHECKOUT_TTL_SEC } from "../premier/boost.ts";
import { toStripeAmount } from "../wallet/money.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { refillLabel, refillPerk } from "../premier/premier-purchase.ts";
import { PLACE_CREATE_CURRENCY, type PlaceCreateRow } from "./place-create-row.ts";

// ── Checkout ─────────────────────────────────────────────────────────────

/** Where Stripe sends the guest back: `?place_create=<row>` (and `&cancel=1`). */
export function returnUrls(returnUrl: string, rowId: string): { success: string; cancel: string } {
  const sep = returnUrl.includes("?") ? "&" : "?";
  const success = `${returnUrl}${sep}place_create=${encodeURIComponent(rowId)}`;
  return { success, cancel: `${success}&cancel=1` };
}

/** The payment in the guest's words: "Add {name} to Mesita" (guests Add
 *  since MESITA-6890; it read "Create {name} on Mesita" before). It is the
 *  line's name when no catalog Product stands in, and always the payment's
 *  description, which the receipt and Stripe's dashboard show (MESITA-7463). */
function checkoutLineName(name: string | null): string {
  const n = (name ?? "").trim();
  return (n ? `Add ${n} to Mesita` : "Add a place to Mesita").slice(0, 250);
}

/** The place's name on Stripe's own page (MESITA-7463, Pato: "send the place
 *  name to stripe checkout too"): a line by the pay button. The catalog
 *  Product keeps the line's title, so admin prices and Sales still hang off
 *  one Product; an ad-hoc product a place would not. Stripe reads this text
 *  as Markdown, so the characters that would format it are dropped. A row
 *  with no name sends nothing. */
function checkoutSubmitText(name: string | null): { custom_text: { submit: { message: string } } } | Record<string, never> {
  const n = (name ?? "").replace(/[*_`\[\]()<>\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  return n ? { custom_text: { submit: { message: `Adding ${n} to Mesita.` } } } : {};
}

/** The session's own expiry, fixed by the row so a retried create with the
 *  same idempotency key sends the same parameters. */
export function sessionExpiresSec(row: Pick<PlaceCreateRow, "created_at">): number {
  return Math.floor(Date.parse(row.created_at) / 1000) + CHECKOUT_TTL_SEC;
}

export const checkoutKey = (rowId: string) => `place-create-checkout-${rowId}`;
export const refundKey = (rowId: string) => `place-create-refund-${rowId}`;
/** The plan's part only, after premier_add_days refused (MESITA-5712). */
export const planRefundKey = (rowId: string) => `place-create-plan-refund-${rowId}`;
/** premier_add_days's request id: the plan lands once per row. */
export const planRequestId = (rowId: string) => `place_create:${rowId}`;

/** Stripe's plan line: "Mesita Pro · Shows up higher · one year". */
function checkoutPlanLineName(tier: 1 | 2): string {
  return `${refillLabel(tier)} · ${refillPerk(tier)} · one year`;
}

/** The line's picture on Stripe's page (Pato, 2026-11-29, MESITA-5203: "add
 *  a color or image or something"): Mesita's app icon, a PNG mesita.ai
 *  serves. Not the place's Google photo: Google wants its author shown next
 *  to it, and Stripe's line has no room for that. */
const PLACE_CREATE_CHECKOUT_IMAGE = "https://mesita.ai/apple-icon";

/** What the Checkout says about the place beyond its name (MESITA-7534, Pato:
 *  "better checkout, like more description… pass metadata"): Google's facts
 *  from the read that let the add through, and the visitor's language. */
export type CheckoutLook = {
  address: string | null;
  category: string | null;
  country: string | null;
  photoUrl: string | null;
  photoAuthor: string | null;
  /** The site's language; null: Stripe picks the browser's, the words are English. */
  language: "en" | "es" | null;
};

const CHECKOUT_ICON = "https://mesita.ai/guest/mesita-icon.png";

const LOOK_WORDS = {
  en: {
    name: (n: string) => `Add ${n} to Mesita`,
    page: "A full page on Mesita, visible to everyone: photos, hours, reviews and prices, built by AI in about 2 minutes.",
    found: "Mesita users find it when they choose where to go. The owner can claim it and manage its profile, Premier and prepaid sales in Mesita Business.",
    once: "One payment, no subscription.",
    photo: (by: string) => `Photo: ${by}`,
    submit: (n: string) => `${n} will be on Mesita, visible to everyone, in about 2 minutes. Your receipt goes to your email.`,
  },
  es: {
    name: (n: string) => `Agrega ${n} a Mesita`,
    page: "Una página completa en Mesita, visible para todos: fotos, horario, reseñas y precios, armada por IA en unos 2 minutos.",
    found: "Los usuarios de Mesita lo encuentran cuando eligen a dónde ir. El dueño puede hacer Claim y manejar su perfil, Premier y Prepaid & Wholesale Sales en Mesita Business.",
    once: "Un solo pago, sin suscripción.",
    photo: (by: string) => `Foto: ${by}`,
    submit: (n: string) => `${n} estará en Mesita, visible para todos, en unos 2 minutos. Tu recibo llega a tu correo.`,
  },
};

/** Stripe reads its custom text as Markdown: the characters that would format
 *  it are dropped. */
const plain = (s: string | null, max: number) => (s ?? "").replace(/[*_`\[\]()<>\\]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** The plain Checkout with the place's own line, words and metadata laid over
 *  it. It moves no money: the amount, the currency, the row's metadata and the
 *  addresses stay as `placeCreateCheckoutParams` wrote them, so a Checkout
 *  Stripe refuses for its looks can open plain (openCheckout). The place line
 *  is always inline here: a catalog Price could not carry these words. */
export function withCheckoutLook(params: Record<string, unknown>, row: PlaceCreateRow, look: CheckoutLook): Record<string, unknown> {
  const words = LOOK_WORDS[look.language ?? "en"];
  const name = plain(row.name, 200) || (look.language === "es" ? "tu lugar" : "a place");
  const placeCents = row.place_amount_cents ?? row.amount_cents;
  const facts: Record<string, string> = {};
  for (const [k, v] of Object.entries({
    place_name: row.name,
    place_address: look.address,
    place_category: look.category,
    place_country: look.country,
    language: look.language,
    source: row.consumer_id ? "signed_in" : "guest_web",
  })) if (v) facts[k] = v.slice(0, 500);
  const metadata = { ...facts, ...(params.metadata as Record<string, string>) };
  const photo = look.photoUrl && look.photoUrl.startsWith("https://") && look.photoUrl.length <= 2048 ? look.photoUrl : null;
  // What is bought and who sees it first: Stripe folds the line after two rows
  // (Pato, MESITA-7541: "mention there that visible to everyone").
  const description = [
    words.page,
    words.found,
    words.once,
    [look.category, look.address].filter(Boolean).join(" · "),
    photo && look.photoAuthor ? words.photo(look.photoAuthor) : "",
  ].filter(Boolean).map((s) => /[.!?]$/.test(s) ? s : `${s}.`).join(" ").slice(0, 900);
  const [, ...rest] = params.line_items as Record<string, unknown>[];
  return {
    ...params,
    ...(look.language ? { locale: look.language === "es" ? "es-419" : "en" } : {}),
    branding_settings: {
      display_name: "Mesita",
      icon: { type: "url", url: CHECKOUT_ICON },
      button_color: "#191116",
      background_color: "#ffffff",
      border_style: "rounded",
      font_family: "inter",
    },
    metadata,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: PLACE_CREATE_CURRENCY,
        unit_amount: toStripeAmount(placeCents, PLACE_CREATE_CURRENCY),
        product_data: { name: words.name(name).slice(0, 250), description, images: [photo ?? PLACE_CREATE_CHECKOUT_IMAGE], metadata: facts },
      },
    }, ...rest],
    custom_text: { submit: { message: words.submit(name) } },
    payment_intent_data: { ...(params.payment_intent_data as Record<string, unknown>), metadata },
  };
}

/** The dressed Checkout's own idempotency key: two starts of one row that read
 *  different facts must not send one key with two bodies. */
export function checkoutLookKey(rowId: string, params: Record<string, unknown>): string {
  let h = 5381;
  for (const c of JSON.stringify(params)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `${checkoutKey(rowId)}-${h.toString(36)}`;
}

export function placeCreateCheckoutParams(args: {
  /** The payer's Stripe Customer; null for an anonymous add (MESITA-6612):
   *  Checkout then names no customer. */
  customer: string | null;
  row: PlaceCreateRow;
  returnUrl: string;
  /** MESITA-6460: the stored Stripe Price of "Mesita Standard" (Admin ›
   *  Pricing's save made it). The place line charges that Price when the
   *  row's place part is its amount; a discounted or older part charges its
   *  own amount on the same Product. Absent: the line names itself (rows and
   *  tests from before the catalog). */
  standard?: CatalogPrice;
}): Record<string, unknown> {
  const { row, standard } = args;
  const urls = returnUrls(args.returnUrl, row.id);
  const plan = row.plan_tier ?? 0;
  const metadata: Record<string, string> = {
    // The plan's shared keys (MESITA-6460): place_id is the row until the place exists.
    ...planCheckoutMetadata({ kind: "place_create", placeId: row.id, payerId: row.consumer_id ?? "", flowId: row.funnel_flow_id ?? null }),
    row_id: row.id,
    google_place_id: row.google_place_id,
  };
  // An anonymous row names no payer (MESITA-6612): Stripe metadata is strings,
  // so the keys are left out, never sent empty.
  if (row.consumer_id) metadata.consumer_id = row.consumer_id;
  else delete metadata.payer_id;
  const customer = args.customer ? { customer: args.customer } : {};
  // The code rides on the session so settle can match it (MESITA-5752).
  if (row.partner_code) metadata.partner_code = row.partner_code;
  const placeCents = row.place_amount_cents ?? row.amount_cents;
  const lineItems: Record<string, unknown>[] = [
    standard && standard.unitAmountCents === placeCents
      ? { quantity: 1, price: standard.priceId }
      : standard
      ? { quantity: 1, price_data: { currency: PLACE_CREATE_CURRENCY, unit_amount: toStripeAmount(placeCents, PLACE_CREATE_CURRENCY), product: standard.productId } }
      : {
        quantity: 1,
        price_data: {
          currency: PLACE_CREATE_CURRENCY,
          unit_amount: toStripeAmount(placeCents, PLACE_CREATE_CURRENCY),
          product_data: { name: checkoutLineName(row.name), images: [PLACE_CREATE_CHECKOUT_IMAGE] },
        },
      },
  ];
  if (plan > 0) {
    // One line per part, one payment (MESITA-5712).
    metadata.plan_tier = String(plan);
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: PLACE_CREATE_CURRENCY,
        unit_amount: toStripeAmount(row.plan_amount_cents, PLACE_CREATE_CURRENCY),
        product_data: { name: checkoutPlanLineName(plan as 1 | 2), images: [PLACE_CREATE_CHECKOUT_IMAGE] },
      },
    });
  }
  return {
    mode: "payment",
    payment_method_types: ["card"],
    ...customer,
    client_reference_id: row.id,
    success_url: urls.success,
    cancel_url: urls.cancel,
    expires_at: sessionExpiresSec(row),
    metadata,
    line_items: lineItems,
    ...checkoutSubmitText(row.name),
    payment_intent_data: { metadata, description: checkoutLineName(row.name) },
  };
}

type SessionRead =
  | {
    kind: "paid";
    paymentIntent: string | null;
    charge: string | null;
  }
  /** Stripe still takes payment (`open`) or completed without payment (M1). */
  | { kind: "pending"; open: boolean; url: string | null }
  | { kind: "expired" }
  | { kind: "mismatch"; why: string; /** The session completed or paid: money may be involved, so the row stays open (M1). */ settled?: boolean };

/** What a session says about THIS row. Security: nothing is trusted unless
 *  the session is the row's own (id, metadata.row_id, guest) and charges the
 *  row's amount, currency and mode. Paid only on `payment_status = paid`. */
export function classifyPlaceCreateSession(session: Record<string, unknown>, row: PlaceCreateRow): SessionRead {
  const meta = (session.metadata ?? {}) as Record<string, string>;
  if (row.checkout_session_id && session.id !== row.checkout_session_id) return { kind: "mismatch", why: "session_id" };
  if (meta.row_id !== row.id) return { kind: "mismatch", why: "row_id" };
  // An anonymous row (MESITA-6612) matches only a session that names no guest.
  if ((meta.consumer_id ?? null) !== row.consumer_id) return { kind: "mismatch", why: "consumer" };
  // The total is the row's stored total, and the row's parts add up to it.
  if (session.amount_total !== toStripeAmount(row.amount_cents, row.currency)) return { kind: "mismatch", why: "amount" };
  if (row.place_amount_cents != null && row.place_amount_cents + (row.plan_amount_cents ?? 0) !== row.amount_cents) {
    return { kind: "mismatch", why: "parts" };
  }
  if ((meta.plan_tier ?? "0") !== String(row.plan_tier ?? 0)) return { kind: "mismatch", why: "plan" };
  // A discounted row: its total is the list less the discount, and the
  // session names the same code (MESITA-5752). A session for the list price
  // already failed the amount above.
  if (row.partner_code) {
    if (row.list_amount_cents == null || row.list_amount_cents - (row.discount_cents ?? 0) !== row.amount_cents) {
      return { kind: "mismatch", why: "discount" };
    }
  }
  if ((meta.partner_code ?? "") !== (row.partner_code ?? "")) return { kind: "mismatch", why: "partner_code" };
  if (String(session.currency ?? "").toLowerCase() !== row.currency) return { kind: "mismatch", why: "currency" };
  if (session.livemode !== row.livemode) return { kind: "mismatch", why: "livemode" };
  // A row is paid only by a one-time session (a session that names no mode
  // is the one-time kind); the subscription mode left with MESITA-7312.
  if (session.mode === "subscription") return { kind: "mismatch", why: "mode" };
  if (session.payment_status === "paid") {
    const pi = session.payment_intent;
    let paymentIntent: string | null = null;
    let charge: string | null = null;
    if (typeof pi === "string") paymentIntent = pi;
    else if (pi && typeof pi === "object") {
      const o = pi as { id?: unknown; latest_charge?: unknown };
      paymentIntent = typeof o.id === "string" ? o.id : null;
      const lc = o.latest_charge;
      charge = typeof lc === "string" ? lc : lc && typeof lc === "object" ? String((lc as { id?: unknown }).id ?? "") || null : null;
    }
    return { kind: "paid", paymentIntent, charge };
  }
  if (session.status === "expired") return { kind: "expired" };
  return {
    kind: "pending",
    open: session.status === "open",
    url: typeof session.url === "string" ? session.url : null,
  };
}

export async function readPlaceCreateSession(stripe: StripeCall, row: PlaceCreateRow): Promise<SessionRead> {
  const id = row.checkout_session_id;
  if (!id) return { kind: "mismatch", why: "no_session" };
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(id)}`, { expand: ["payment_intent"] });
  const read = classifyPlaceCreateSession(session, row);
  if (read.kind !== "mismatch") return read;
  return { ...read, settled: session.status === "complete" || session.payment_status === "paid" };
}

/** MESITA-6630: was this row opened by the anonymous door? consumer_id null
 *  alone does not say so (a deleted guest's row is SET NULL too); the row's
 *  own `anonymous` mark does, set only by place_create_open p_anonymous. A row
 *  opened before the mark existed is unmarked: false. No Stripe read. */
export function openedAnonymously(row: Pick<PlaceCreateRow, "consumer_id" | "anonymous">): boolean {
  return row.anonymous === true && row.consumer_id === null;
}
