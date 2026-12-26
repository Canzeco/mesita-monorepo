// The guest's Stripe customer (MESITA-2925): one per guest and mode, shared
// by every guest checkout (the guest Upgrade, Mesita One, place creation,
// saved cards). Business Premier subscriptions and their pledge writes were
// removed by MESITA-5423: Mesita never bills a place.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

/** Stable key: one Stripe customer per guest and mode. */
export const customerKey = (consumerId: string, livemode: boolean) =>
  `premier-customer:${consumerId}:${livemode ? "live" : "test"}`;

export async function readCustomer(admin: SupabaseClient, consumerId: string, livemode: boolean): Promise<string | null> {
  const { data, error } = await admin
    .from("consumer_stripe_customers")
    .select("stripe_customer")
    .eq("consumer_id", consumerId)
    .eq("livemode", livemode)
    .maybeSingle();
  if (error) throw new Error(`customer_read: ${error.message}`);
  return (data as { stripe_customer: string } | null)?.stripe_customer ?? null;
}

/** The guest's Stripe customer for this mode, created once. Two tabs at once
 *  share one customer: Stripe's idempotency key returns the same one and the
 *  row is written only if none exists. */
export async function ensureCustomer(
  admin: SupabaseClient,
  stripe: StripeCall,
  consumerId: string,
  email: string | null,
  livemode: boolean,
): Promise<string> {
  const existing = await readCustomer(admin, consumerId, livemode);
  if (existing) return existing;
  const created = await stripe(
    "POST",
    "customers",
    { ...(email ? { email } : {}), metadata: { mesita_consumer_id: consumerId } },
    { idempotencyKey: customerKey(consumerId, livemode) },
  );
  const id = idOf(created);
  if (!id) throw new Error("customer_create: no id");
  const { error } = await admin
    .from("consumer_stripe_customers")
    .upsert({ consumer_id: consumerId, livemode, stripe_customer: id }, {
      onConflict: "consumer_id,livemode",
      ignoreDuplicates: true,
    });
  if (error) throw new Error(`customer_write: ${error.message}`);
  return (await readCustomer(admin, consumerId, livemode)) ?? id;
}

function idOf(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string") return (v as { id: string }).id;
  return null;
}
