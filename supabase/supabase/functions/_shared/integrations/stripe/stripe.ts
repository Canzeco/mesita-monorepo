// Stripe, for every function that moves money: which key and universe
// (test or live) a call runs in, the one HTTP client, and the return-address
// guard for Checkout, and how a Stripe error reads (its code, a refusal,
// a missing object, an expandable field's id). Premier (boost.ts), payments,
// vouchers and the Pay card part all call Stripe through here.
//
// Two universes, two switches:
//   STRIPE_MODE           Premier, on Mesita's own account
//   PAYMENTS_STRIPE_MODE  money on places' connected accounts: vouchers, the
//                         Pay card part, the waiter's charge,
//                         refunds, close-out
// so taking Premier live cannot take payments live by accident, and the other
// way round. Same platform account and the same keys. A value other than
// exactly `live` is test; live without STRIPE_ALLOW_LIVE=true is refused, and
// a mode never falls through to the other mode's key. Pato flips them;
// agents never do.

export type ReadEnv = (name: string) => string | undefined;
const envRead: ReadEnv = (name) => Deno.env.get(name);

type ModeVar = "STRIPE_MODE" | "PAYMENTS_STRIPE_MODE";

const wantsLive = (modeVar: ModeVar, read: ReadEnv) => (read(modeVar) ?? "").trim() === "live";
const allowsLive = (read: ReadEnv) => (read("STRIPE_ALLOW_LIVE") ?? "").trim() === "true";

function secretKey(modeVar: ModeVar, read: ReadEnv): string | null {
  return secretKeyFor(wantsLive(modeVar, read), read);
}

/** The secret key of one universe, whatever the mode switches say now: a
 *  subscription is ended with the key it was sold under (MESITA-5976). Live
 *  still needs STRIPE_ALLOW_LIVE=true. */
export function secretKeyFor(livemode: boolean, read: ReadEnv = envRead): string | null {
  if (livemode && !allowsLive(read)) return null;
  const key = (read(livemode ? "STRIPE_SECRET_KEY_LIVE" : "STRIPE_SECRET_KEY_TEST") ?? "").trim();
  return key === "" ? null : key;
}

function liveMode(modeVar: ModeVar, read: ReadEnv): boolean {
  return wantsLive(modeVar, read) && allowsLive(read);
}

/** Premier's secret key for the active universe, or null. */
export function boostStripeKey(read: ReadEnv = envRead): string | null {
  return secretKey("STRIPE_MODE", read);
}

/** True when Premier runs on the live key (a test customer does not exist in
 *  live mode, so customers are stored per mode). */
export function boostLivemode(read: ReadEnv = envRead): boolean {
  return liveMode("STRIPE_MODE", read);
}

/** Payments' secret key for the active universe, or null. */
export function paymentsStripeKey(read: ReadEnv = envRead): string | null {
  return secretKey("PAYMENTS_STRIPE_MODE", read);
}

/** True when payments run on the live key: every livemode column a payment
 *  row, account row or fee row carries is compared against this. */
export function paymentsLivemode(read: ReadEnv = envRead): boolean {
  return liveMode("PAYMENTS_STRIPE_MODE", read);
}

/** The key that sends payouts to people (Global Payouts, MESITA-7129), in the
 *  payments universe, or null. Stripe refuses a full-access key for payouts in
 *  live mode, so live needs its own restricted key, STRIPE_PAYOUTS_KEY_LIVE
 *  (rk_live_...); any other key there is null. Test uses the sandbox key. */
export function payoutsStripeKey(read: ReadEnv = envRead): string | null {
  if (!wantsLive("PAYMENTS_STRIPE_MODE", read)) return secretKeyFor(false, read);
  if (!allowsLive(read)) return null;
  const key = (read("STRIPE_PAYOUTS_KEY_LIVE") ?? "").trim();
  return key.startsWith("rk_live_") ? key : null;
}

/** Stripe.js's key for the payments universe, or null when it is not set
 *  (STRIPE_PUBLISHABLE_KEY_TEST / _LIVE). A key of the other mode is null. */
export function paymentsPublishableKey(livemode: boolean, read: ReadEnv = envRead): string | null {
  const key = (read(livemode ? "STRIPE_PUBLISHABLE_KEY_LIVE" : "STRIPE_PUBLISHABLE_KEY_TEST") ?? "").trim();
  return key.startsWith(livemode ? "pk_live_" : "pk_test_") ? key : null;
}

/** Checkout's return address: https on mesita.ai (and its subdomains), or
 *  http on a local dev host. Never anywhere else: Vercel builds only `main`,
 *  so no *.vercel.app address is Mesita's to return to (MESITA-5571). */
export function isAllowedReturnUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol === "http:") return host === "localhost" || host === "127.0.0.1";
  if (u.protocol !== "https:") return false;
  return host === "mesita.ai" || host.endsWith(".mesita.ai");
}

/** Stripe's form encoding: nested keys as a[b][c], arrays as a[0][b]. */
function stripeForm(params: Record<string, unknown>): string {
  const out = new URLSearchParams();
  const walk = (prefix: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) {
      v.forEach((item, i) => walk(`${prefix}[${i}]`, item));
    } else if (typeof v === "object") {
      for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
        walk(prefix ? `${prefix}[${k}]` : k, child);
      }
    } else {
      out.append(prefix, String(v));
    }
  };
  walk("", params);
  return out.toString();
}

/** A Stripe API error with its type and code (card_error, idempotency_error…). */
export class StripeError extends Error {
  constructor(
    readonly path: string,
    readonly type: string,
    readonly code: string,
    readonly httpStatus: number,
    message: string,
  ) {
    super(`stripe ${path}: ${message}`);
  }
}

/** The short code a failed Stripe call leaves on a row: Stripe's error code,
 *  else its type, at most 64 characters; `stripe_unreachable` for a throw that
 *  never reached Stripe (network, abort). */
export function stripeErrorCode(err: unknown): string {
  if (err instanceof StripeError) return (err.code || err.type || "stripe_error").slice(0, 64);
  return "stripe_unreachable";
}

/** A Stripe error that is Stripe's verdict on the request (nothing was made):
 *  a 4xx other than 409 (an idempotent twin still in flight). */
export function isStripeRefusal(err: unknown): err is StripeError {
  return err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 409;
}

/** The id of an expandable Stripe field: the string itself, or the expanded
 *  object's `id`; null when empty or absent. */
export function stripeObjectId(v: unknown): string | null {
  if (typeof v === "string") return v || null;
  if (v && typeof v === "object") return String((v as { id?: unknown }).id ?? "") || null;
  return null;
}

export type StripeCall = (
  method: "GET" | "POST" | "DELETE",
  path: string,
  params?: Record<string, unknown>,
  /** `version`: a Stripe-Version header for this one call (Connect's account
   *  create needs a preview version, MESITA-3296); unset is the key's default.
   *  `stripeAccount`: a Stripe-Account header, so the call runs on the
   *  place's connected account (direct charges and their refunds,
   *  MESITA-3302); unset is Mesita's own account (Premier).
   *  `signal`: aborts the fetch (a wallet read's budget), never the caller's
   *  database write. */
  opts?: { idempotencyKey?: string; version?: string; stripeAccount?: string; signal?: AbortSignal },
) => Promise<Record<string, unknown>>;

/** Cancels a PaymentIntent on the place's account when a purchase cannot go
 *  on, and never throws: a cancel Stripe refuses is logged and the caller
 *  carries on. `as` holds what differs by caller, each its own exact strings:
 *  the idempotency key's prefix (`<keyPrefix>:<rowId>:<piId>`), the log tag
 *  and the name the row's id is logged under (MESITA-7978). */
export async function cancelPaymentIntentQuietly(
  stripe: StripeCall,
  account: string,
  piId: string,
  rowId: string,
  as: { keyPrefix: string; logTag: string; idField: string },
): Promise<void> {
  try {
    await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/cancel`, {}, {
      stripeAccount: account,
      idempotencyKey: `${as.keyPrefix}:${rowId}:${piId}`,
    });
  } catch (err) {
    console.error(`[${as.logTag}] cancel_failed`, JSON.stringify({ [as.idField]: rowId, code: stripeErrorCode(err) }));
  }
}

export function stripeClient(key: string, fetchFn: typeof fetch = fetch): StripeCall {
  return async (method, path, params, opts) => {
    const body = params ? stripeForm(params) : "";
    const url = `https://api.stripe.com/v1/${path}${method === "GET" && body ? `?${body}` : ""}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    };
    if (opts?.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
    if (opts?.version) headers["Stripe-Version"] = opts.version;
    if (opts?.stripeAccount) headers["Stripe-Account"] = opts.stripeAccount;
    const res = await fetchFn(url, { method, headers, body: method === "GET" ? undefined : body, signal: opts?.signal });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = (data.error ?? {}) as { message?: string; type?: string; code?: string };
      throw new StripeError(path, err.type ?? "", err.code ?? "", res.status, err.message ?? String(res.status));
    }
    return data;
  };
}
