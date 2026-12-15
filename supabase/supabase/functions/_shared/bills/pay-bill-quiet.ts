// The quiet side of a bill (MESITA-5271, MESITA-5273, MESITA-5940): when the
// other phone went silent, how long its grace is, and when a running ticket
// is due to end. Pure; the views, the ends and the sweeps read it.

import type { PayBillGrace } from "../wallet/money-config.ts";
import type { BillRow } from "./pay-bill.ts";

/** Quiet this long and the other phone gets a line (MESITA-5271). */
const QUIET_SHOWN_SECONDS = 20;

type QuietBill =
  & Pick<BillRow, "status" | "updated_at" | "deadline_at" | "ended_by" | "left_by" | "guest_seen_at" | "waiter_seen_at">
  & Partial<Pick<BillRow, "charging_at" | "ending_at" | "guest_away_until" | "waiter_away_until">>;

/** When the OTHER side's silence started, as `viewer` judges it, in ms; null
 *  when that side is not watched now (pay_bill_seen's turn rules). Its last
 *  read, the bill's last change or the end of its lock allowance (MESITA-5940),
 *  whichever is latest: an allowance puts it in the future. Pure. */
export function quietSince(b: QuietBill, viewer: "guest" | "waiter"): number | null {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return null;
  if (b.status === "accepted" && (b.charging_at || b.ending_at)) return null;
  // Before Send (and while a decline is fixed) only the waiter is watched.
  if (viewer === "waiter" && (b.status === "open" || b.status === "declined")) return null;
  // A side that gave its half may put the phone away: the guest from their Pay
  // on, the waiter from Send on (MESITA-7096). The clock still ends it.
  if (viewer === "waiter" && b.status === "accepted") return null;
  if (viewer === "guest" && (b.status === "sent" || b.status === "accepted")) return null;
  const seen = viewer === "guest" ? b.waiter_seen_at : b.guest_seen_at;
  const away = viewer === "guest" ? b.waiter_away_until : b.guest_away_until;
  const changed = Date.parse(b.updated_at);
  return Math.max(seen ? Date.parse(seen) : changed, changed, away ? Date.parse(away) : changed);
}

/** THE OTHER PHONE IS QUIET (Pato, MESITA-5271: both screens say it before the
 *  kill). The twin of pay_bill_seen's rules, read from the viewer's side: the
 *  viewer's own poll is what ends the ticket for the other side, so it is the
 *  viewer who is told. Null when the other side is not watched now (not their
 *  turn) or has read within QUIET_SHOWN_SECONDS, or within its grace when
 *  that is shorter: a grace under the line (the waiter's 15 s default,
 *  MESITA-5823) is answered once it runs out, with closes_in_s 0, so the
 *  sweep (silentSide) ends at the grace and never at the line. `closes_in_s`
 *  can be up to 5 s early (stamps are throttled), so the screens say "about".
 *  It counts down to the configured grace (MESITA-5715). Pure. */
export function otherQuiet(
  b: QuietBill,
  viewer: "guest" | "waiter",
  nowMs: number,
  grace: PayBillGrace,
): { quiet_s: number; closes_in_s: number } | null {
  const otherAt = quietSince(b, viewer);
  if (otherAt === null) return null;
  const quiet = Math.floor((nowMs - otherAt) / 1000);
  const gone = goneSeconds(viewer, grace);
  if (!Number.isFinite(quiet) || quiet < Math.min(QUIET_SHOWN_SECONDS, gone)) return null;
  const closesIn = Math.max(gone - quiet, 0);
  // The 10-minute clock ends it first: the screens show that clock instead.
  const clockLeft = Math.floor((Date.parse(b.deadline_at) - nowMs) / 1000);
  if (Number.isFinite(clockLeft) && clockLeft <= closesIn) return null;
  return { quiet_s: quiet, closes_in_s: closesIn };
}

/** How long the OTHER side may be silent before `side`'s poll ends the
 *  ticket: the waiter's poll judges the guest, the guest's the waiter. Pure. */
export function goneSeconds(side: "guest" | "waiter", grace: PayBillGrace): number {
  return side === "waiter" ? grace.guest_seconds : grace.waiter_seconds;
}

/** Which side has gone silent past its limit on its turn, or null (MESITA-5273):
 *  the twin of pay_bill_seen read from both sides at once, for the cron when no
 *  phone is left to poll. The waiter is checked first: where both are watched
 *  and both ran out, it is the waiter who left. A ticket whose clock ran out
 *  is the timer's, not a silence. Pure. */
export function silentSide(b: Parameters<typeof otherQuiet>[0], nowMs: number, grace: PayBillGrace): "guest" | "waiter" | null {
  if (otherQuiet(b, "guest", nowMs, grace)?.closes_in_s === 0) return "waiter";
  if (otherQuiet(b, "waiter", nowMs, grace)?.closes_in_s === 0) return "guest";
  return null;
}

/** THE EXACT END (MESITA-5940): the moment, in ms, a running ticket is due to
 *  end with nobody reading it: its clock, or a watched side's silence start
 *  (quietSince) plus that side's grace, whichever comes first. From that
 *  moment on silentSide (or the timer sweep) answers. Null when nothing can
 *  end it now. Pure. */
export function billDueMs(b: QuietBill, grace: PayBillGrace): number | null {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return null;
  if (b.status === "accepted" && (b.charging_at || b.ending_at)) return null;
  const dues = [Date.parse(b.deadline_at)];
  for (const viewer of ["guest", "waiter"] as const) {
    const since = quietSince(b, viewer);
    if (since !== null) dues.push(since + goneSeconds(viewer, grace) * 1000);
  }
  const due = Math.min(...dues.filter(Number.isFinite));
  return Number.isFinite(due) ? due : null;
}
