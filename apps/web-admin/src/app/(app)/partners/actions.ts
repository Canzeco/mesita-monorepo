"use server";

// People › Referrals (MESITA-5755): thin wrappers over admin-partners-list and
// admin-partner-code-deactivate (MESITA-5726). Types mirror
// supabase/functions/_shared/partners/admin.ts.

import { efInvoke } from "@/lib/supabase-ef";

export type PartnerCodeStatus = "active" | "expired" | "deactivated";
export type PartnerStripeStatus = "none" | "onboarding" | "ready";
export type PartnerPurchaseKind = "place_create" | "premier";
export type PartnerCommissionStatus = "pending" | "transferred" | "reversed" | "owed_back" | "void";

/** One currency's figures, in whole cents of `currency`. */
export type CurrencyTotals = {
  currency: string;
  purchases: number;
  paid_cents: number;
  commission_cents: number;
  transferred_cents: number;
};

export type AdminPartnerCode = {
  id: string;
  code: string;
  status: PartnerCodeStatus;
  created_at: string;
  expires_at: string;
  deactivated_at: string | null;
  deactivated_by: string | null;
  purchases: number;
  totals: CurrencyTotals[];
};

export type AdminPartnerCommission = {
  id: string;
  created_at: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  status: PartnerCommissionStatus;
  transferred_at: string | null;
};

export type AdminPartner = {
  id: string;
  consumer_id: string | null;
  name: string;
  stripe_status: PartnerStripeStatus;
  deactivated_at: string | null;
  created_at: string;
  codes: AdminPartnerCode[];
  purchases: number;
  totals: CurrencyTotals[];
  /** Absent from a server older than MESITA-5755. */
  commissions?: AdminPartnerCommission[];
};

export type PartnersData = { test_mode: boolean; partners: AdminPartner[] };

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export async function listPartners(): Promise<Result<PartnersData>> {
  const r = await efInvoke<Partial<PartnersData>>("admin-partners-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, test_mode: r.data.test_mode ?? false, partners: r.data.partners ?? [] };
}

/** Turns one code off for good; a second call changes nothing. */
export async function deactivatePartnerCode(codeId: string): Promise<Result<{ deactivated_at: string | null }>> {
  const r = await efInvoke<{ deactivated_at?: string | null }>("admin-partner-code-deactivate", { code_id: codeId });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, deactivated_at: r.data.deactivated_at ?? null };
}
