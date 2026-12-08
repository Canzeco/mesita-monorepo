import { z } from "zod";

import { callBusiness, EdgeError } from "@/lib/edge";

// Monitor's reads (web-business lib/business-api.ts). A list that does not
// name its currency is refused, as on the web: no screen guesses one.

const face = z.object({ avatar_url: z.string().nullish().catch(null).transform((v) => v ?? null), instagram: z.boolean().catch(false) }).nullish().catch(null);
const named = z.string().min(1);

const customerRow = z.object({
  customer: z.string(),
  owed_cents: z.number().catch(0),
  last_seen: z.string().catch(""),
  guest: z.string().catch("Guest"),
  face,
  saved: z.boolean().catch(false),
  visits: z.number().catch(0),
  spent_cents: z.number().catch(0),
  vouchers: z.number().catch(0),
  currency: named,
});
export type CustomerRow = z.infer<typeof customerRow>;

const customerCursor = z.object({ owed: z.number(), last_seen: z.string(), key: z.string() }).nullish().catch(null);
export type CustomerCursor = z.infer<typeof customerCursor>;

const customersAnalytics = z.object({
  customers: z.number(),
  saved: z.number(),
  visited: z.number(),
  returning: z.number(),
  bought: z.number(),
  visits: z.number(),
  spent_cents: z.number(),
  average_spent_cents: z.number(),
  owed_cents: z.number(),
});
export type CustomersAnalytics = z.infer<typeof customersAnalytics>;

const customersPage = z.object({
  test_mode: z.boolean().catch(false),
  timezone: z.string().catch("America/Mexico_City"),
  currency: named,
  count: z.number().catch(0),
  owed_cents: z.number().catch(0),
  rows: z.array(customerRow).catch([]),
  next: customerCursor,
  analytics: customersAnalytics.nullish().catch(null),
});
export type CustomersPage = z.infer<typeof customersPage>;

/** business-place-customers-list: guests with money rows here, what the place owes each. */
export async function listCustomers(placeId: string, customer: string | null, before?: CustomerCursor): Promise<CustomersPage> {
  try {
    return await callBusiness(
      "business-place-customers-list",
      { place_id: placeId, ...(customer ? { customer } : {}), ...(before ? { before } : {}) },
      customersPage,
    );
  } catch (e) {
    if (e instanceof EdgeError && e.code === "unreadable_answer") throw new CurrencyMissing();
    throw e;
  }
}

/** The answer named no currency (a server from before the currency rule). */
export class CurrencyMissing extends Error {
  constructor() {
    super("currency_missing");
  }
}
