"use server";

// The end of a place's Commerce account (MESITA-7124): what it would owe, and
// the end itself. Server actions over business-commerce-terminate, which lets
// only the place's owner through and answers 404 not_available while the
// `commerce_terminate` flag is off.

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
