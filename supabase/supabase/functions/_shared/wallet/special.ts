// Special vouchers (MESITA-7718): the gate, the configuration and the reads
// every Special path shares.
//
// THE THREE KINDS. A voucher is Standard (the place's own switch and its
// balance limit), Special (credit a place sells out of a Menu Advance:
// Mesita paid the place first and takes its share of each sale) or a Bid.
// voucherKindOf (money-state.ts) is the one test.
//
// THE GATE, one for listing and for selling: the flag `special_vouchers`
// AND money_config.collect_special_share. Both are off, and both move only
// by a migration. Off, no Special voucher is listed, none is sold (the buy
// door answers 409 special_off before any row opens, and
// wallet_open_purchase refuses the key too), and every read answers what it
// answered before Special existed.
//
// OLD CLIENTS. A read returns Special rows only to a client that sends
// `special: true` in its body, and only while the gate is on
// (specialShown). Without the marker a client never sees a key it has no
// name for.
//
// The numbers are app_config.special_config (bonus_bps 3333, place_share_bps
// 1000). Mesita's share of a sale is fee.ts specialShareCents; nothing here
// computes it. No code here moves money.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAppConfig } from "../admin/write-config.ts";
import { flagOn } from "../core/flags.ts";
import { type MoneyConfig, readMoneyConfig } from "./money-config.ts";
import { SPECIAL_VOUCHER_KEYS, type SpecialVoucherKey, voucherKindOf } from "./money-state.ts";
import { type SpecialConfig, specialConfigFrom } from "./money.ts";
import type { SpecialOfferInput } from "./vouchers.ts";

/** The gate from its two halves, as booleans already read. Pure. */
export function specialGateFrom(flag: boolean, money: Pick<MoneyConfig, "collect_special_share">): boolean {
  return flag === true && money.collect_special_share === true;
}

/** The gate, read now: the flag AND the share switch. `money` is the
 *  money_config the caller already read for this request; absent, it is read
 *  here. A failed read of either half reads as off. */
export async function specialGate(admin: SupabaseClient, money?: Pick<MoneyConfig, "collect_special_share">): Promise<boolean> {
  const config = money ?? await readMoneyConfig(admin);
  // The cheap half first: with the switch off the flag is never read.
  if (config.collect_special_share !== true) return false;
  return specialGateFrom(await flagOn(admin, "special_vouchers"), config);
}

/** Whether a read shows Special rows to this caller: the client sent
 *  `special: true` (exactly the boolean) AND the gate is on. Pure. */
export function specialShownFrom(marker: unknown, gate: boolean): boolean {
  return marker === true && gate === true;
}

/** specialShownFrom, reading the gate only when the marker is there: a
 *  client without it costs no read and gets today's answer. */
export async function specialShown(admin: SupabaseClient, marker: unknown, money?: Pick<MoneyConfig, "collect_special_share">): Promise<boolean> {
  if (marker !== true) return false;
  return await specialGate(admin, money);
}

/** Rows without the Special ones, unless they are shown. The one filter
 *  every list read uses, so "hidden" means the same everywhere. Pure. */
export function withoutSpecial<T extends { voucher?: string | null }>(rows: readonly T[], shown: boolean): T[] {
  return shown ? [...rows] : rows.filter((r) => voucherKindOf(r.voucher) !== "special");
}

/** app_config.special_config, read now. A missing row or column reads the
 *  default; a failed read THROWS: a price is never guessed for a sale
 *  (wallet_open_purchase recomputes it from the same row and would refuse). */
export async function readSpecialConfig(admin: SupabaseClient): Promise<SpecialConfig> {
  const res = await readAppConfig(admin, "special_config", "special_config_read");
  if (!res.ok) throw new Error("special_config_read");
  return specialConfigFrom((res.row as Record<string, unknown> | null)?.special_config);
}

/** How many whole vouchers of each Special key a place can still sell, each
 *  counted whole within one advance (place_special_left_batch). */
export type SpecialLeft = Record<SpecialVoucherKey, number>;

const LEFT_COLUMN = { special_small: "special_small_left", special_big: "special_big_left" } as const satisfies Record<SpecialVoucherKey, string>;

/** One batch row as counts by key; a missing or bad number reads 0. Pure. */
export function specialLeftFrom(row: Record<string, unknown> | null | undefined): SpecialLeft {
  const out = {} as SpecialLeft;
  for (const k of SPECIAL_VOUCHER_KEYS) {
    const n = Number(row?.[LEFT_COLUMN[k]] ?? 0);
    out[k] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return out;
}

/** "N left" for several places in one call. A place the function does not
 *  answer for sells none. Throws when the read fails. */
export async function readSpecialLeftMany(admin: SupabaseClient, placeIds: readonly string[], livemode: boolean): Promise<Map<string, SpecialLeft>> {
  const out = new Map<string, SpecialLeft>();
  if (placeIds.length === 0) return out;
  const { data, error } = await admin.rpc("place_special_left_batch", { p_place_ids: [...placeIds], p_livemode: livemode });
  if (error) throw new Error(`place_special_left_batch: ${error.message}`);
  for (const row of (data ?? []) as Array<Record<string, unknown>>) {
    if (typeof row.place_id === "string") out.set(row.place_id, specialLeftFrom(row));
  }
  for (const id of placeIds) if (!out.has(id)) out.set(id, specialLeftFrom(null));
  return out;
}

/** What one place's Special offer is built from: the configuration (a
 *  failed read throws, as every price read does) and the vouchers left,
 *  best-effort (a failed read is logged and reads null: the page still
 *  offers, and the buy door re-checks under its lock). */
export async function readSpecialOfferInput(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<SpecialOfferInput> {
  const [config, left] = await Promise.all([
    readSpecialConfig(admin),
    readSpecialLeftMany(admin, [placeId], livemode).then((m) => m.get(placeId) ?? null).catch((err) => {
      console.error("[special] left_read", JSON.stringify({ place_id: placeId, error: err instanceof Error ? err.message : String(err) }));
      return null;
    }),
  ]);
  return { config, left };
}

// ── Types the next pieces build on (B admin, C Business, D guests) ─────────

export type { SpecialOffer, SpecialOfferRow, SpecialReason } from "./vouchers.ts";
export type { SpecialAdvancePurchase, SpecialAdvanceRow, SpecialAdvancesList, SpecialAdvanceStatus, SpecialPlaceRow } from "../admin/special-advances.ts";
export type { SpecialConfig } from "./money.ts";
export type { SpecialVoucherKey, VoucherKind } from "./money-state.ts";

/** A capacity line's kind (MESITA-7712): the balance limit, or Special
 *  capacity. */
export type CapacityKind = "standard" | "special";

/** A place's capacity of one kind, in the place's currency's hundredths:
 *  the live limit and what is owed against it. For `special`,
 *  `outstanding_cents` is the credit linked to Special lines plus the face
 *  still open on advances; for `standard`, place_standard_outstanding. */
export type CapacityInfo = { kind: CapacityKind; limit_cents: number; outstanding_cents: number; available_cents: number };

/** Both capacities of a place, reviewed apart; null where a place has none. */
export type CapacityByKind = Record<CapacityKind, CapacityInfo | null>;

/** A row of Activity (the guest's, the place's or Admin's) with its voucher
 *  kind beside whatever the row already carries. `kind` values a client
 *  already validates are never widened; the voucher kind is its own field. */
export type ActivityRowKind = { voucher_kind: "standard" | "special" | "bid" };
