import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// The place's Commerce account (MESITA-7124; web lib/commerce-account and
// lib/api/commerce): what it owes, and its end. The server lets only the
// place's owner through, and answers not_available while its flag is off.

export const commerceSchema = z.object({
  commerce_account_id: z.string(),
  number: z.number(),
  status: z.enum(["open", "payment_due", "in_collection", "clearing", "settled"]),
  currency: z.string(),
  /** What it owes, or would owe if it ended now. */
  owed_cents: z.number(),
  guests: z.number().catch(0),
  gifts: z.number().catch(0),
  bids: z.number().catch(0),
  /** The money in flight an end waits for, or null. */
  in_flight: z.string().nullish().catch(null),
  terminated_at: z.string().nullish().catch(null),
  /** On the Commerce page's read: whether this person may end it. */
  can_terminate: z.boolean().catch(false).default(false),
});
export type CommerceAccount = z.infer<typeof commerceSchema>;

export async function previewCommerceEnd(placeId: string): Promise<CommerceAccount> {
  const r = await callBusiness("business-commerce-terminate", { place_id: placeId, action: "preview" }, z.object({ account: commerceSchema }));
  return r.account;
}

/** `expectedCents` is the amount on screen: the server refuses
 *  amount_changed when it is no longer the one. */
export async function terminateCommerce(placeId: string, accountId: string, expectedCents: number): Promise<void> {
  await callBusiness(
    "business-commerce-terminate",
    { place_id: placeId, action: "terminate", commerce_account_id: accountId, expected_cents: expectedCents },
    z.object({}).passthrough(),
  );
}
