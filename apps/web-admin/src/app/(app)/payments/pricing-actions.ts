"use server";

// Admin › Pricing (MESITA-6354): a thin wrapper over admin-pricing-get and
// admin-pricing-save. The server judges every save; a stale stamp answers
// 409 and nothing is written.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import type { CountryPrices, PlatformKey, Pricing, PricedVoucher } from "./pricing-rules";

const CHANGED = "Someone else changed these prices since this page loaded. Reload the page, then save again.";

export async function getPricing(): Promise<ActionResult<{ pricing: Pricing }>> {
  const r = await efInvoke<Pricing & { ok: true }>("admin-pricing-get", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, pricing: r.data };
}

export type VoucherSave = {
  prices: Record<string, Partial<Record<PricedVoucher, number>>>;
  bonus_bps: Partial<Record<PricedVoucher, number>>;
};

export async function saveVoucher(v: VoucherSave, stamp: string): Promise<ActionResult<{ voucher_stamp: string; vouchers: Pricing["vouchers"] }>> {
  const r = await efInvoke<{ voucher_stamp: string; vouchers: Pricing["vouchers"] }>("admin-pricing-save", {
    vouchers: v,
    expected_voucher_stamp: stamp,
  });
  if (!r.ok) return { ok: false, error: r.status === 409 || r.code === "config_conflict" ? CHANGED : r.error };
  return { ok: true, voucher_stamp: r.data.voucher_stamp, vouchers: r.data.vouchers };
}

export async function savePlatformPrice(
  key: PlatformKey,
  prices: CountryPrices,
  stamp: string,
): Promise<ActionResult<{ platform_stamp: string; platform: Pricing["platform"]; stripe_prices: NonNullable<Pricing["stripe_prices"]> }>> {
  const r = await efInvoke<{ platform_stamp: string; platform: Pricing["platform"]; stripe_prices?: Pricing["stripe_prices"] }>("admin-pricing-save", {
    [key]: prices,
    expected_platform_stamp: stamp,
  });
  if (!r.ok) return { ok: false, error: r.status === 409 || r.code === "config_conflict" ? CHANGED : r.error };
  return { ok: true, platform_stamp: r.data.platform_stamp, platform: r.data.platform, stripe_prices: r.data.stripe_prices ?? {} };
}
