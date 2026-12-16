// Stripe's v2 API (MESITA-7129): Global Payouts lives only there. It differs
// from the v1 client in stripe.ts in three ways: a body is JSON, every call
// must name its API version, and a call on a recipient's own objects names
// them in Stripe-Context. Errors are the same StripeError.

import { StripeError } from "./stripe.ts";

/** The version every v2 call names. Recipient bank accounts and payout
 *  intents as read here exist from 2026-10-28.endive on. */
export const STRIPE_V2_VERSION = "2026-11-18.endive";

/** GET sends `params` in the address (arrays as include[0]=…), POST as JSON.
 *  `context`: the recipient (acct_...) whose objects the call reads. */
export type StripeV2Call = (
  method: "GET" | "POST",
  path: string,
  params?: Record<string, unknown>,
  opts?: { idempotencyKey?: string; context?: string },
) => Promise<Record<string, unknown>>;

function query(params: Record<string, unknown>): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) value.forEach((item, i) => out.append(`${key}[${i}]`, String(item)));
    else if (value !== undefined && value !== null) out.append(key, String(value));
  }
  return out.toString();
}

export function stripeV2Client(key: string, fetchFn: typeof fetch = fetch): StripeV2Call {
  return async (method, path, params, opts) => {
    const search = method === "GET" && params ? `?${query(params)}` : "";
    const headers: Record<string, string> = {
      Authorization: `Bearer ${key}`,
      "Stripe-Version": STRIPE_V2_VERSION,
    };
    if (method === "POST") headers["Content-Type"] = "application/json";
    if (opts?.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
    if (opts?.context) headers["Stripe-Context"] = opts.context;
    const res = await fetchFn(`https://api.stripe.com/v2/${path}${search}`, {
      method,
      headers,
      body: method === "POST" ? JSON.stringify(params ?? {}) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = (data.error ?? {}) as { message?: string; type?: string; code?: string };
      throw new StripeError(path, err.type ?? "", err.code ?? "", res.status, err.message ?? String(res.status));
    }
    return data;
  };
}
