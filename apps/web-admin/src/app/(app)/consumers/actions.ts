"use server";

// Manage › Consumers (MESITA-5386): thin wrappers over admin-web-list-consumers
// (every guest + the VIP codes) and admin-web-save-vip-code (issue, revoke,
// remove a guest's VIP).

import { efInvoke } from "@/lib/supabase-ef";

export type VipCodeStatus = "unused" | "used" | "revoked";

/** One invitation code as _shared/vip-codes.ts loadVipCodes returns it. */
export type VipCode = {
  id: string;
  last4: string;
  label: string | null;
  status: VipCodeStatus;
  createdAt: string;
  usedAt: string | null;
  usedByName: string | null;
  usedByCode: string | null;
  revokedAt: string | null;
};

/** One guest as admin-web-list-consumers returns it. */
export type Consumer = {
  id: string;
  name: string;
  code: string | null;
  email: string | null;
  phone: string | null;
  instagram: string | null;
  plan: "free" | "premium";
  /** Why this guest is VIP: an invitation code, Instagram, or not VIP. */
  vipReason: "code" | "instagram" | null;
  /** Places this guest manages on Mesita Business. */
  managesPlaces: number;
  isTest: boolean;
  createdAt: string;
};

/** A failure keeps the EF's code, so the page can react (a 409 refreshes the list). */
type Fail = { ok: false; error: string; code: string | null };

export async function listConsumers(): Promise<
  { ok: true; consumers: Consumer[]; codes: VipCode[] | null } | Fail
> {
  const r = await efInvoke<{ consumers?: Consumer[]; vipCodes?: VipCode[] | null }>("admin-web-list-consumers", {});
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, consumers: r.data.consumers ?? [], codes: r.data.vipCodes ?? null };
}

/** Issue a code. `issuedCode` is the full twelve digits, in this answer only. */
export async function issueVipCode(
  label: string,
): Promise<{ ok: true; issuedCode: string; codes: VipCode[] | null } | Fail> {
  const r = await efInvoke<{ issuedCode?: string; codes?: VipCode[] | null }>("admin-web-save-vip-code", { label });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  if (!r.data.issuedCode) return { ok: false, error: "The server answered without a code.", code: null };
  return { ok: true, issuedCode: r.data.issuedCode, codes: r.data.codes ?? null };
}

/** Revoke an unused code. 409 code_not_unused: it was used or revoked meanwhile. */
export async function revokeVipCode(id: string): Promise<{ ok: true; codes: VipCode[] | null } | Fail> {
  const r = await efInvoke<{ codes?: VipCode[] | null }>("admin-web-save-vip-code", { id, revoke: true });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, codes: r.data.codes ?? null };
}

/** Take VIP away from a guest who came in by code. The code stays used. */
export async function removeGuestVip(consumerId: string): Promise<{ ok: true } | Fail> {
  const r = await efInvoke<Record<string, unknown>>("admin-web-save-vip-code", { consumerId, removeVip: true });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true };
}
