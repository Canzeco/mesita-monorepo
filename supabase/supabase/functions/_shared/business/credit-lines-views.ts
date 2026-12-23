// Credit lines as the screens read them (MESITA-5409; split out of
// credit-lines.ts, MESITA-7051): the state, kind and chain view of each line,
// and the reads behind it (readPlaceLines, readLineUse).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { rate4 } from "./fx.ts";
import { type CapacityKind, capacityKindOf, CREDIT_LINE_COLUMNS, type CreditLineRow } from "./credit-lines.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";

/** pending · approved (waiting for Stripe, MESITA-7407) · live (approved and
 *  Stripe ready, not ended) · rejected · withdrawn · ended */
export type CreditLineState = "pending" | "approved" | "live" | "rejected" | "withdrawn" | "ended";
export type CreditLineKind = "signed" | "legacy" | "manual";

export type CreditLineView = {
  id: string;
  /** Position in the chain, 1 = oldest live line; null when not live. */
  seq: number | null;
  state: CreditLineState;
  kind: CreditLineKind;
  /** MESITA-7712: which capacity the row is, standard or special. `kind`
   *  above was taken long before (how the row was made), so the row's own
   *  kind reads under this name. */
  capacity_kind: CapacityKind;
  /** The total asked for; null for a granted or carried-over one. */
  usd_cents: number | null;
  /** The limit it was asked from; the row's local amount is the difference. */
  raises_from_usd_cents: number;
  currency: string;
  local_cents: number;
  /** 4 decimals; null for legacy and manual lines. */
  fx_rate: string | null;
  fx_date: string | null;
  fx_source: CreditLineRow["fx_source"];
  fee_min_bps: number;
  fee_max_bps: number;
  fee_bps: number;
  terms_version: string;
  signed_at: string;
  signed_by_email: string | null;
  decided_at: string | null;
  decision_note: string | null;
  ended_at: string | null;
  end_note: string | null;
  accepted_at: string | null;
  accepted_by_email: string | null;
  used_cents: number;
  remaining_cents: number;
};

export function lineState(row: Pick<CreditLineRow, "status" | "ended_at" | "accepted_at">): CreditLineState {
  if (row.status === "approved") return row.ended_at ? "ended" : row.accepted_at ? "live" : "approved";
  return row.status;
}

function lineKind(source: CreditLineRow["fx_source"]): CreditLineKind {
  return source === "legacy" ? "legacy" : source === "manual" ? "manual" : "signed";
}

/** What each live line holds, by line id (SQL: place_credit_line_chain). */
type LineUse = ReadonlyMap<string, number>;

const byChainOrder = (a: CreditLineRow, b: CreditLineRow) =>
  a.signed_at < b.signed_at ? -1 : a.signed_at > b.signed_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** Every line of a place as the screens read it. Only live lines in the
 *  place's currency are in the chain (seq, used, remaining). */
export function lineViews(rows: readonly CreditLineRow[], placeCurrency: string, use: LineUse): CreditLineView[] {
  const sorted = [...rows].sort(byChainOrder);
  const live = sorted.filter((r) => lineState(r) === "live" && r.currency === placeCurrency.toLowerCase());
  const seqOf = new Map(live.map((r, i) => [r.id, i]));
  return sorted.map((r) => {
    const i = seqOf.get(r.id);
    const u = i === undefined ? 0 : Math.min(Math.max(use.get(r.id) ?? 0, 0), Number(r.local_cents));
    return {
      id: r.id,
      seq: i === undefined ? null : i + 1,
      state: lineState(r),
      kind: lineKind(r.fx_source),
      capacity_kind: capacityKindOf(r),
      usd_cents: r.usd_cents === null ? null : Number(r.usd_cents),
      raises_from_usd_cents: Number(r.raises_from_usd_cents ?? 0),
      // Stored lower case (MESITA-6213); the screens read ISO upper case.
      currency: r.currency.toUpperCase(),
      local_cents: Number(r.local_cents),
      fx_rate: r.fx_rate === null ? null : rate4(String(r.fx_rate)),
      fx_date: r.fx_date,
      fx_source: r.fx_source,
      fee_min_bps: r.fee_min_bps,
      fee_max_bps: r.fee_max_bps,
      fee_bps: r.fee_bps,
      terms_version: r.terms_version,
      signed_at: r.signed_at,
      signed_by_email: r.signed_by_email,
      decided_at: r.decided_at,
      decision_note: r.decision_note,
      ended_at: r.ended_at,
      end_note: r.end_note,
      accepted_at: r.accepted_at ?? null,
      accepted_by_email: r.accepted_by_email ?? null,
      used_cents: u,
      remaining_cents: i === undefined ? 0 : Number(r.local_cents) - u,
    };
  });
}

/** The lines of the place's open Commerce account (MESITA-7123), oldest first.
 *  MESITA-7712: of one kind, standard unless asked, so a page that shows the
 *  balance limit never lists a Future Sales capacity row among its lines. */
export async function readPlaceLines(admin: SupabaseClient, placeId: string, livemode: boolean, kind: CapacityKind = "standard"): Promise<CreditLineRow[]> {
  const { data, error } = await admin.from("place_credit_lines").select(`${CREDIT_LINE_COLUMNS}, ${OPEN_ACCOUNT}`)
    .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("kind", kind).order("signed_at", { ascending: true }).order("id", { ascending: true });
  if (error) throw new Error(`place_credit_lines: ${error.message}`);
  return (data ?? []) as CreditLineRow[];
}

/** What each live line of a place holds: the sum of the ledger links that
 *  drew on it or repaid it, the oldest line repaid first (MESITA-5590).
 *  MESITA-7712: the standard lines only; nothing draws on a special one. */
export async function readLineUse(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<LineUse> {
  const { data, error } = await admin.rpc("place_credit_line_chain", { p_place_id: placeId, p_livemode: livemode });
  if (error) throw new Error(`place_credit_line_chain: ${error.message}`);
  return new Map(((data ?? []) as { line_id: string; used_cents: number | string }[]).map((r) => [r.line_id, Number(r.used_cents)]));
}
