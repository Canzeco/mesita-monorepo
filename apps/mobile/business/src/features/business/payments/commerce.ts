import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// The place's Merchant account (MESITA-7124; web lib/commerce-account and
// lib/api/commerce): what it owes, its end, and the payment of what it owes
// (MESITA-7128). The server lets only the place's owner through, and answers
// not_available while its flag is off.

/** The debt of an ended account: what a card payment of it totals now, why
 *  there is none, and the payment that stands. */
const debtSchema = z.object({
  quote: z
    .object({
      fee_cents: z.number(),
      late_cents: z.number(),
      total_cents: z.number(),
    })
    .nullish()
    .catch(null),
  blocked: z.string().nullish().catch(null),
  payment: z
    .object({
      status: z.string(),
      total_cents: z.number(),
      /** The day Stripe says the money arrives: a UTC day. */
      available_on: z.string().nullish(),
      paid_at: z.string().nullish(),
    })
    .nullish()
    .catch(null),
});

/** One guest's refund as the place reads it (MESITA-8053; web
 *  lib/commerce-account PlaceRefund). A row with a state this build does not
 *  know is left out. */
const refundSchema = z.object({
  id: z.string(),
  guest: z.string().nullish().catch(null),
  amount_cents: z.number(),
  currency: z.string(),
  status: z.enum([
    "waiting",
    "not_recovered",
    "with_mesita",
    "on_its_way",
    "paid",
  ]),
});
const refundsSchema = z.object({
  rows: z.array(z.unknown()).transform((rows) =>
    rows.flatMap((r) => {
      const p = refundSchema.safeParse(r);
      return p.success ? [p.data] : [];
    }),
  ),
  more: z.boolean().catch(false),
});

export const commerceSchema = z.object({
  commerce_account_id: z.string(),
  number: z.number(),
  status: z.enum([
    "open",
    "payment_due",
    "in_collection",
    "clearing",
    "settled",
  ]),
  currency: z.string(),
  /** What it owes, or would owe if it ended now. */
  owed_cents: z.number(),
  guests: z.number().catch(0),
  gifts: z.number().catch(0),
  bids: z.number().catch(0),
  /** The money in flight an end waits for, or null. */
  in_flight: z.string().nullish().catch(null),
  terminated_at: z.string().nullish().catch(null),
  /** On the Payments page's read: whether this person may pay the debt now. */
  can_pay: z.boolean().catch(false).default(false),
  debt: debtSchema.nullish().catch(null),
  /** The owner's alone, once the account ended. */
  refunds: refundsSchema.nullish().catch(null),
});
export type CommerceAccount = z.infer<typeof commerceSchema>;

export async function previewCommerceEnd(
  placeId: string,
): Promise<CommerceAccount> {
  const r = await callBusiness(
    "business-commerce-terminate",
    { place_id: placeId, action: "preview" },
    z.object({ account: commerceSchema }),
  );
  return r.account;
}

/** `expectedCents` is the amount on screen: the server refuses
 *  amount_changed when it is no longer the one. */
export async function terminateCommerce(
  placeId: string,
  accountId: string,
  expectedCents: number,
): Promise<void> {
  await callBusiness(
    "business-commerce-terminate",
    {
      place_id: placeId,
      action: "terminate",
      commerce_account_id: accountId,
      expected_cents: expectedCents,
    },
    z.object({}).passthrough(),
  );
}

/** Stripe's page for the whole debt; the server works out the amount. */
export async function startDebtPayment(
  placeId: string,
  accountId: string,
  returnUrl: string,
  lang: string,
): Promise<string> {
  const r = await callBusiness(
    "business-commerce-debt-start",
    {
      place_id: placeId,
      commerce_account_id: accountId,
      return_url: returnUrl,
      lang,
    },
    z.object({ url: z.string() }),
  );
  return r.url;
}
