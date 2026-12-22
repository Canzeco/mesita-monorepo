// The nightly Special report (MESITA-7718), run by cron-wallet-reconcile
// after wallet_reconcile_run. Four things no purchase path can see on its
// own, each a list a person reads in the cron's log and answer:
//
//   no_give_back        Special purchases that ended (expired or failed)
//                       while their advance is still open, whose credit did
//                       not go back to the advance (given_back_cents below
//                       the credit sold). The give-back skips a closed or
//                       missing advance on purpose, so those are not listed.
//   over_face           advances, closed ones too, that sold more credit
//                       than their face: a purchase that had failed or
//                       expired was paid late, after its credit was sold
//                       again. With the amount over and the last purchase
//                       paid on that advance.
//   share_return_owed   per place, the open total a place is owed back of
//                       Mesita's share after refunds and lost disputes
//                       (share_return_owed_cents above zero: Stripe's fee
//                       refund and an admin's settlement both lower it).
//   share_owed          Special purchases paid without Mesita's share on the
//                       charge (share_owed_cents).
//
// It only reads. Nothing here moves money, writes a row or changes a status.
// The lists are capped (REPORT_MAX); `capped` says when a list is short.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { SPECIAL_VOUCHER_KEYS } from "./money-state.ts";

/** The most rows one list reads and reports. */
export const REPORT_MAX = 1000;

const ENDED = ["expired", "failed"];
const OPEN_ADVANCE = ["selling", "sold_out", "paused"];

type PurchaseRaw = {
  id: string;
  place_id: string;
  status: string;
  currency: string;
  livemode: boolean;
  amount_cents: number | null;
  bonus_cents: number | null;
  given_back_cents: number | null;
  special_advance_id: string | null;
  share_owed_cents: number | null;
  share_return_owed_cents: number | null;
  share_return_settled_at: string | null;
  paid_at: string | null;
};

type AdvanceRaw = { id: string; place_id: string; currency: string; livemode: boolean; face_cents: number; sold_cents: number; status: string };

export type NoGiveBack = { purchase_id: string; place_id: string; advance_id: string; status: string; credit_cents: number; given_back_cents: number; missing_cents: number };
export type OverFace = { advance_id: string; place_id: string; currency: string; livemode: boolean; face_cents: number; sold_cents: number; over_cents: number; last_paid_purchase_id: string | null };
export type ShareReturnOwed = { place_id: string; currency: string; livemode: boolean; purchases: number; owed_cents: number };
export type ShareOwed = { purchase_id: string; place_id: string; currency: string; livemode: boolean; share_owed_cents: number };

export type SpecialReport = {
  no_give_back: NoGiveBack[];
  over_face: OverFace[];
  share_return_owed: ShareReturnOwed[];
  share_owed: ShareOwed[];
  /** The lists that hit REPORT_MAX and may be short. */
  capped: string[];
};

const n = (v: number | null | undefined) => Math.max(0, Number(v ?? 0) || 0);

/** Ended purchases whose credit did not go back, among those whose advance
 *  is still open. Pure. */
export function noGiveBack(purchases: readonly PurchaseRaw[], openAdvances: ReadonlySet<string>): NoGiveBack[] {
  const out: NoGiveBack[] = [];
  for (const p of purchases) {
    if (!p.special_advance_id || !openAdvances.has(p.special_advance_id)) continue;
    const credit = n(p.amount_cents) + n(p.bonus_cents);
    const back = n(p.given_back_cents);
    if (back >= credit) continue;
    out.push({ purchase_id: p.id, place_id: p.place_id, advance_id: p.special_advance_id, status: p.status, credit_cents: credit, given_back_cents: back, missing_cents: credit - back });
  }
  return out;
}

/** Advances that sold past their face, with the last purchase paid on each
 *  (the late payment, when there is one). Pure. */
export function overFace(advances: readonly AdvanceRaw[], paid: readonly Pick<PurchaseRaw, "id" | "special_advance_id" | "paid_at">[]): OverFace[] {
  const last = new Map<string, { id: string; at: number }>();
  for (const p of paid) {
    if (!p.special_advance_id || !p.paid_at) continue;
    const at = Date.parse(p.paid_at);
    const seen = last.get(p.special_advance_id);
    if (!seen || at > seen.at) last.set(p.special_advance_id, { id: p.id, at });
  }
  return advances.filter((a) => n(a.sold_cents) > n(a.face_cents)).map((a) => ({
    advance_id: a.id,
    place_id: a.place_id,
    currency: a.currency,
    livemode: a.livemode,
    face_cents: n(a.face_cents),
    sold_cents: n(a.sold_cents),
    over_cents: n(a.sold_cents) - n(a.face_cents),
    last_paid_purchase_id: last.get(a.id)?.id ?? null,
  }));
}

/** Each place's open total, by currency and Stripe mode. Pure. */
export function shareReturnOwedByPlace(purchases: readonly PurchaseRaw[]): ShareReturnOwed[] {
  const by = new Map<string, ShareReturnOwed>();
  for (const p of purchases) {
    const owed = n(p.share_return_owed_cents);
    if (owed <= 0) continue;
    const key = `${p.place_id}|${p.currency}|${p.livemode}`;
    const row = by.get(key) ?? { place_id: p.place_id, currency: p.currency, livemode: p.livemode, purchases: 0, owed_cents: 0 };
    row.purchases += 1;
    row.owed_cents += owed;
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => b.owed_cents - a.owed_cents || (a.place_id < b.place_id ? -1 : 1));
}

/** Purchases paid without Mesita's share on the charge. Pure. */
export function shareOwed(purchases: readonly PurchaseRaw[]): ShareOwed[] {
  return purchases.filter((p) => n(p.share_owed_cents) > 0)
    .map((p) => ({ purchase_id: p.id, place_id: p.place_id, currency: p.currency, livemode: p.livemode, share_owed_cents: n(p.share_owed_cents) }));
}

const PURCHASE_COLUMNS =
  "id, place_id, status, currency, livemode, amount_cents, bonus_cents, given_back_cents, special_advance_id, share_owed_cents, share_return_owed_cents, share_return_settled_at, paid_at";

/** The four lists, read now. A read that fails throws: the cron answers 500,
 *  never an empty report that reads as "all clear". */
export async function specialReport(admin: SupabaseClient): Promise<SpecialReport> {
  const keys = [...SPECIAL_VOUCHER_KEYS];
  const purchases = () => admin.from("wallet_purchases").select(PURCHASE_COLUMNS).in("voucher", keys);
  const [ended, returnOwed, owed, advances] = await Promise.all([
    purchases().in("status", ENDED).not("special_advance_id", "is", null).order("created_at", { ascending: false }).limit(REPORT_MAX),
    purchases().gt("share_return_owed_cents", 0).limit(REPORT_MAX),
    purchases().gt("share_owed_cents", 0).order("paid_at", { ascending: false }).limit(REPORT_MAX),
    // Every advance, closed ones too: a late payment counts on a closed
    // advance as well (it stays closed), and sold past the face is reported
    // whatever the status. Newest first, so a capped read keeps the recent.
    admin.from("special_advances").select("id, place_id, currency, livemode, face_cents, sold_cents, status").order("created_at", { ascending: false }).limit(REPORT_MAX),
  ]);
  for (const [name, res] of [["ended", ended], ["share_return_owed", returnOwed], ["share_owed", owed], ["advances", advances]] as const) {
    if (res.error) throw new Error(`special_report ${name}: ${res.error.message}`);
  }
  const advanceRows = (advances.data ?? []) as AdvanceRaw[];
  const over = advanceRows.filter((a) => n(a.sold_cents) > n(a.face_cents));
  let paid: Array<Pick<PurchaseRaw, "id" | "special_advance_id" | "paid_at">> = [];
  if (over.length > 0) {
    const res = await admin.from("wallet_purchases").select("id, special_advance_id, paid_at").in("special_advance_id", over.map((a) => a.id))
      .not("paid_at", "is", null).order("paid_at", { ascending: false }).limit(REPORT_MAX);
    if (res.error) throw new Error(`special_report paid: ${res.error.message}`);
    paid = (res.data ?? []) as typeof paid;
  }
  const capped = ([["no_give_back", ended.data], ["share_return_owed", returnOwed.data], ["share_owed", owed.data], ["over_face", advances.data]] as const)
    .filter(([, rows]) => (rows?.length ?? 0) >= REPORT_MAX).map(([name]) => name);
  return {
    no_give_back: noGiveBack((ended.data ?? []) as PurchaseRaw[], new Set(advanceRows.filter((a) => OPEN_ADVANCE.includes(a.status)).map((a) => a.id))),
    over_face: overFace(over, paid),
    share_return_owed: shareReturnOwedByPlace((returnOwed.data ?? []) as PurchaseRaw[]),
    share_owed: shareOwed((owed.data ?? []) as PurchaseRaw[]),
    capped,
  };
}

/** How many things the report found, for the log line's first glance. Pure. */
export function specialReportCounts(r: SpecialReport): Record<"no_give_back" | "over_face" | "share_return_owed" | "share_owed", number> {
  return { no_give_back: r.no_give_back.length, over_face: r.over_face.length, share_return_owed: r.share_return_owed.length, share_owed: r.share_owed.length };
}
