// THE GUIDE'S QUICK FILTER (MESITA-8161, Pato 2026-12-30: "un filtrador rápido
// de quién es premier, quién es partner y como todos los demás"). Premier paid
// to be shown higher; a Partner accepts prepayments; a place can be both, and
// then it answers to either. `other` is a place that is neither. The filter
// runs over the ranked ids, before the cut to the pins, so a Partner far down
// the order still shows.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { withVouchersUpTo } from "../business/payments-list-row.ts";
import { CatalogReadError } from "./area-read.ts";

const MAP_KINDS = ["premier", "partner", "other"] as const;
export type MapKind = (typeof MAP_KINDS)[number];

/** The request's `kind`; anything else is no filter. */
export function readMapKind(raw: unknown): MapKind | null {
  return MAP_KINDS.find((k) => k === raw) ?? null;
}

/** How deep the rank answers for a filtered map: every place of a city. */
export const KIND_RANK_LIMIT = 5000;

/** Does a place answer to the filter? */
export function matchesKind(kind: MapKind, is: { premier: boolean; partner: boolean }): boolean {
  if (kind === "other") return !is.premier && !is.partner;
  return is[kind];
}

/** Every Partner's id: Prepayments on, and a voucher with a bonus on sale
 *  now, the rule the web's card reads (`cardBonuses`). Few places switch it on,
 *  so they are read whole, not per map. A failed read is the map's 502, never
 *  a map that says there are no Partners. */
export async function readPartnerIds(admin: SupabaseClient): Promise<Set<string>> {
  const PAGE = 1000;
  const rows: { id: string }[] = [];
  for (let from = 0;; from += PAGE) {
    const { data, error } = await admin.from("place_settings").select("place_id")
      .eq("prepayments", true).order("place_id").range(from, from + PAGE - 1);
    if (error) throw new CatalogReadError(1, 0, error.code ?? null, error.message);
    const page = (data ?? []) as { place_id: string }[];
    rows.push(...page.map((r) => ({ id: r.place_id })));
    if (page.length < PAGE) break;
  }
  const priced = await withVouchersUpTo(admin, rows);
  return new Set(priced.filter((p) => p.vouchers_on_sale && (p.vouchers_up_to_pct ?? 0) > 0).map((p) => p.id));
}
