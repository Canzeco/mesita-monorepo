// The cron's bill sweeps (MESITA-5236, MESITA-5273, MESITA-5940): tickets
// with no phone left to read them end on time (sweep-cron.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPayBillGrace } from "../wallet/money-config.ts";
import { tellPlaces } from "../business/place-live.ts";
import { BILL_COLUMNS, type BillRow } from "./pay-bill.ts";
import { billDueMs, silentSide } from "./pay-bill-quiet.ts";
import { endTicket } from "./pay-bill-end.ts";

/** The next moment after `nowMs` one of this universe's running tickets is
 *  due to end (billDueMs), or null. The bill sweep waits for it inside its
 *  minute instead of ending it up to a minute late (sweep-cron.ts). */
export async function nextBillDueMs(admin: SupabaseClient, livemode: boolean, nowMs = Date.now()): Promise<number | null> {
  const grace = await readPayBillGrace(admin);
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .gt("deadline_at", new Date(nowMs).toISOString())
    .order("deadline_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_next_due: ${error.message}`);
  let next: number | null = null;
  for (const b of (data ?? []) as BillRow[]) {
    const due = billDueMs(b, grace);
    if (due !== null && due > nowMs && (next === null || due < next)) next = due;
  }
  return next;
}

/** THE SILENT SWEEP (MESITA-5273): with both phones gone nobody polls, so a
 *  side silent past its limit was ended only by the 10-minute clock. The cron
 *  ends it as that side leaving, through endTicket, so the hold comes back
 *  minutes sooner and the guest is told why. The grace is read here, once per
 *  sweep (MESITA-5715). Only tickets unchanged for the shorter of the two
 *  graces are read: no side can be past its limit on a newer one. Each place
 *  whose ticket ended is told once, at the end (MESITA-5892), or added to
 *  `places` for a caller that tells them itself. */
export async function sweepSilentBills(admin: SupabaseClient, livemode: boolean, nowMs = Date.now(), places?: Set<string>): Promise<{ ended: number; failed: number }> {
  const told = places ?? new Set<string>();
  const grace = await readPayBillGrace(admin);
  const shortest = Math.min(grace.guest_seconds, grace.waiter_seconds);
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .gt("deadline_at", new Date(nowMs).toISOString())
    .lte("updated_at", new Date(nowMs - shortest * 1000).toISOString())
    .order("updated_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_silent_sweep: ${error.message}`);
  let ended = 0, failed = 0;
  for (const b of (data ?? []) as BillRow[]) {
    try {
      const side = silentSide(b, nowMs, grace);
      if (!side) continue;
      const r = await endTicket(admin, b, `left:${side}`, {}, {}, { places: told });
      if (r.ok && r.outcome === "ended") ended++;
      else if (!r.ok && r.code === "try_again") failed++;
    } catch (err) {
      failed++;
      console.error(`[pay-bill] silent sweep ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!places) await tellPlaces(admin, "bill", told);
  return { ended, failed };
}

/** The settle cron's sweep (MESITA-5236): live tickets of this universe past
 *  their clock end through endTicket, so the hold comes back and the guest is
 *  told even with both phones gone. Places are told as in sweepSilentBills. */
export async function sweepBills(admin: SupabaseClient, livemode: boolean, nowMs = Date.now(), places?: Set<string>): Promise<{ ended: number; failed: number }> {
  const told = places ?? new Set<string>();
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .lte("deadline_at", new Date(nowMs).toISOString())
    .order("deadline_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_sweep: ${error.message}`);
  let ended = 0, failed = 0;
  for (const b of (data ?? []) as BillRow[]) {
    try {
      const r = await endTicket(admin, b, "timer", {}, {}, { places: told });
      if (r.ok && r.outcome === "ended") ended++;
      else if (!r.ok && r.code === "try_again") failed++;
    } catch (err) {
      failed++;
      console.error(`[pay-bill] sweep ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!places) await tellPlaces(admin, "bill", told);
  return { ended, failed };
}
