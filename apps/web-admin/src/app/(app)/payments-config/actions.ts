"use server";

// Admin › Payments (MESITA-3918): a thin wrapper over admin-web-get-voucher-prices.
// Read-only: the voucher catalog changes only in code (_shared/money.ts).
// The package (cashback_defaults, MESITA-5134) is the one editable part.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { PACKAGE_FIELDS, readDefaults, type CashbackDefaults } from "./package-rules";

export type VoucherPriceRow = {
  key: string;
  kind: "open" | "earned";
  bonus_bps: number;
  available_after_sec: number;
  on_sale: boolean;
  prices: Record<string, { price_cents: number; credit_cents: number }>;
};

export type CurrencyRow = { code: string; country: string; small: number; big: number; selling: boolean };

export type { CashbackDefaults } from "./package-rules";

export type VoucherPrices = {
  currencies: string[];
  fee_bps: number;
  vouchers: VoucherPriceRow[];
  currency_list: CurrencyRow[];
  unsupported: { region: string; why: string }[];
  /** Null when the server couldn't read them. */
  cashback_defaults: CashbackDefaults | null;
};

export async function getVoucherPrices(): Promise<ActionResult<VoucherPrices>> {
  const r = await efInvoke<VoucherPrices>("admin-web-get-voucher-prices", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, currencies: r.data.currencies ?? [], fee_bps: r.data.fee_bps ?? 0, vouchers: r.data.vouchers ?? [], currency_list: r.data.currency_list ?? [], unsupported: r.data.unsupported ?? [], cashback_defaults: readDefaults(r.data.cashback_defaults) };
}

/** MESITA-5134: save the package every place runs, the five numbers at
 *  once. A broken rule answers 400 `invalid_package` with the sentence
 *  naming it, shown as is. */
export async function saveCashbackDefaults(d: CashbackDefaults): Promise<ActionResult<{ cashback_defaults: CashbackDefaults }>> {
  const body = Object.fromEntries(PACKAGE_FIELDS.map((k) => [k, d[k]]));
  const r = await efInvoke<{ cashback_defaults: CashbackDefaults }>("admin-web-save-cashback-defaults", body);
  if (!r.ok) return { ok: false, error: r.error };
  const saved = readDefaults(r.data.cashback_defaults);
  if (!saved) return { ok: false, error: "Saved, but the answer had no package. Reload to see it." };
  return { ok: true, cashback_defaults: saved };
}
