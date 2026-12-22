"use server";

// The end of a place's Commerce account (MESITA-7124): what it would owe, and
// the end itself. Server actions over business-commerce-terminate, which lets
// only the place's owner through and answers 404 not_available while the
// `commerce_terminate` flag is off. And the payment of what it owes
// (MESITA-7128), business-commerce-debt-start.

import { type Result, fail } from "@/lib/api/core";
import type { CommerceAccount } from "@/lib/commerce-account";
import { efInvoke } from "@/lib/supabase-ef";

export type { CommerceAccount };

export async function previewCommerceEnd(placeId: string): Promise<Result<CommerceAccount>> {
  const r = await efInvoke<{ account: CommerceAccount }>("business-commerce-terminate", { place_id: placeId, action: "preview" });
  return r.ok ? { ok: true, data: r.data.account } : fail(r);
}

/** `expectedCents` is the amount on screen: the server refuses
 *  amount_changed when it is no longer the one. */
export async function terminateCommerce(placeId: string, accountId: string, expectedCents: number): Promise<Result<null>> {
  const r = await efInvoke<Record<string, unknown>>("business-commerce-terminate", {
    place_id: placeId,
    action: "terminate",
    commerce_account_id: accountId,
    expected_cents: expectedCents,
  });
  return r.ok ? { ok: true, data: null } : fail(r);
}

/** Opens the Stripe Checkout for the whole debt. The server works out the
 *  amount; `returnUrl` is this Payments page. */
export async function startDebtPayment(placeId: string, accountId: string, returnUrl: string, lang: string): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url?: string }>("business-commerce-debt-start", {
    place_id: placeId,
    commerce_account_id: accountId,
    return_url: returnUrl,
    lang,
  });
  if (!r.ok) return fail(r);
  return typeof r.data.url === "string" ? { ok: true, data: { url: r.data.url } } : { ok: false, error: "", code: null };
}
