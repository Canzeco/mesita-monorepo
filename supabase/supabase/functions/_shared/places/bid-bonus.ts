// THE TOP BID BONUS A CARD SHOWS (MESITA-7659, Pato 2026-12-22): the Bid
// Bonus button on a place card and on the place screen reads "+30%", the
// Small Bid's bonus (bid_config.start_bps, kept equal to small_bonus_bps;
// MESITA-7787), in whole percent. A leaf:
// the list rows and the place read both ask it, and it knows nothing of a
// bid's flow.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { flagOn } from "../core/flags.ts";

/** The bonus a bid starts at, in whole percent, or null: the `bids` flag is
 *  off, the read failed, or no bonus is stored. Null draws no Bid Bonus
 *  button anywhere, never a guessed number (fails closed). Never throws. */
export async function bidTopPct(admin: SupabaseClient): Promise<number | null> {
  try {
    if (!(await flagOn(admin, "bids"))) return null;
    const { data, error } = await admin.from("bid_config").select("start_bps").maybeSingle();
    if (error) {
      console.error("[bid-bonus] bid_config read failed; Bid Bonus hidden:", error.message);
      return null;
    }
    return bidPctFromBps((data as { start_bps?: unknown } | null)?.start_bps);
  } catch (e) {
    console.error("[bid-bonus] bidTopPct threw; Bid Bonus hidden:", errorMessage(e));
    return null;
  }
}

/** Basis points as the whole percent a button prints; null unless it is a
 *  bonus above zero. Pure. */
export function bidPctFromBps(bps: unknown): number | null {
  if (typeof bps !== "number" || !Number.isFinite(bps)) return null;
  const pct = Math.round(bps / 100);
  return pct > 0 ? pct : null;
}
