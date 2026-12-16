// The reserve flow's plan rules (MESITA-5383, porting the deleted web guest app's
// lib/reserve-plan.ts + lib/plan-perks.ts + lib/reset-day.ts, MESITA-4393):
// how many reservations are left this month and when the cap blocks. Pure,
// so the gate is tested without the screen (reserve-plan.test.ts). Mesita
// One is sold in the app (MESITA-6289): offerPro, the way back from
// Checkout (returnOutcome) and Me › Plan's notices (planReturn).
//
//   capShown     the server sent both flags (an old EF fails open) and the
//                limit is on (cap_lifted: Admin › System › Limits)
//   capApplies   that, with no live table here (a change never counts)
//   blocked      none left and the cap applies
//   offerPro     Free, no operator cap, none left
//
// The server still enforces the cap at submit
// (consumer-reservation-create); every rule here fails open.

export type GuestPlanView = {
  plan: "free" | "premium";
  granted: boolean;
  cap: number;
  used: number;
  price_cents: number;
  currency: string;
  paid_until: string | null;
  cancel_at_period_end: boolean;
  confirmed?: "paid" | "pending" | "failed";
  cap_lifted?: boolean;
  cap_override?: boolean;
  test_call?: boolean;
};

/** Both flags arrived (the EF that sends them is deployed). */
function flagsPresent(view: GuestPlanView | null): boolean {
  return (
    !!view &&
    typeof view.cap_lifted === "boolean" &&
    typeof view.cap_override === "boolean"
  );
}

export function left(view: GuestPlanView): number {
  return Math.max(view.cap - view.used, 0);
}

/** There is a count to show: MonthBar's gate. */
export function capShown(view: GuestPlanView | null): boolean {
  return flagsPresent(view) && view!.cap_lifted === false;
}

/** The one gate for every notice, offer and disabled Reserve. */
export function capApplies(args: {
  view: GuestPlanView | null;
  checking: boolean;
  hasLiveTable: boolean;
}): boolean {
  return !args.checking && !args.hasLiveTable && capShown(args.view);
}

/** None left. Only meaningful when capApplies. */
export function blocked(view: GuestPlanView | null): boolean {
  return capShown(view) && left(view!) === 0;
}

/** Mesita One would unblock this guest: offer it. The web also asks that
 *  `used` is under Mesita One's cap; consumer-plan-get sends only the guest's
 *  own cap, so that check is the server's (create refuses past the cap). */
/** MESITA ONE IS OFF AT LAUNCH (MESITA-6959, Pato 2026-12-14: "remove it").
 *  Every guest gets the one number on Admin › System › Limits, nothing offers
 *  the upgrade, and Me has no Plan tile. The code stays: to sell it again,
 *  turn this on and give it a number of its own there. */
export const MESITA_ONE_ON = false;

export function offerPro(view: GuestPlanView | null, on: boolean = MESITA_ONE_ON): boolean {
  return on && blocked(view) && view!.plan === "free" && view!.cap_override === false;
}

export type ReturnOutcome =
  /** Not a Checkout return: the form as usual. */
  | { kind: "none" }
  /** Paid: back on the step the guest left, with the new count. */
  | { kind: "paid" }
  /** Stripe has not settled: stay on the Mesita One step, Try again only. */
  | { kind: "pending" }
  /** Stripe says it was not paid: the Mesita One step, free to try again. */
  | { kind: "failed" }
  /** The payment read failed or said nothing: the step with an error. */
  | { kind: "check_failed" }
  /** Cancel or Back: the Mesita One step again, when it still helps. */
  | { kind: "offer" }
  /** Back with the marker but Mesita One no longer helps: the form. */
  | { kind: "form" };

/** The reserve flow's way back from Checkout (the deleted web guest app's returnOutcome). */
export function returnOutcome(args: {
  hasProMarker: boolean;
  sessionId: string | null;
  view: GuestPlanView | null;
  readFailed: boolean;
}): ReturnOutcome {
  if (!args.hasProMarker && !args.sessionId) return { kind: "none" };
  if (args.sessionId) {
    if (args.readFailed || !args.view) return { kind: "check_failed" };
    if (args.view.confirmed === "paid") return { kind: "paid" };
    if (args.view.confirmed === "pending") return { kind: "pending" };
    if (args.view.confirmed === "failed") return args.view.plan === "premium" ? { kind: "paid" } : { kind: "failed" };
    // No verdict (Stripe unreachable): trust the plan.
    return args.view.plan === "premium" ? { kind: "paid" } : { kind: "check_failed" };
  }
  return offerPro(args.view) ? { kind: "offer" } : { kind: "form" };
}

/** Me › Plan after a read (the deleted web guest app's PlanModal): the notice or error to
 *  show, as catalog keys, and whether Checkout's id is done with (paid or
 *  failed) so the address drops it. Pending keeps it, to ask again. */
export function planReturn(view: GuestPlanView, sessionId: string | null): {
  notice: string | null;
  error: string | null;
  clearSession: boolean;
} {
  if (view.confirmed === "paid") return { notice: "bookings.reserve.onMesitaOne", error: null, clearSession: true };
  if (view.confirmed === "pending") return { notice: "bookings.reserve.paymentProcessing", error: null, clearSession: false };
  if (view.confirmed === "failed") {
    // An old return link on a guest who pays for Mesita One says nothing.
    return { notice: null, error: view.plan === "free" ? "bookings.reserve.paymentFailed" : null, clearSession: true };
  }
  if (sessionId && view.plan === "free") return { notice: null, error: "me.plan.checkFailed", clearSession: false };
  return { notice: null, error: null, clearSession: false };
}

/** A pending payment is read again this often, this many times (about a
 *  minute), then Me › Plan offers Check again (the web's MESITA-6050). */
export const PENDING_RECHECK_MS = 4_000;
export const PENDING_RECHECKS = 15;

/** "More on {resetDay()}." — the next calendar month's start, in Mesita's
 *  timezone (as the deleted web guest app's reset-day.ts). `locale` writes it in
 *  the guest's language ("1 dic", MESITA-5833); English by default. */
export function resetDay(now = new Date(), locale = "en"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  return new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString(locale === "en" ? "en-US" : locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
