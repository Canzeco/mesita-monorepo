// The reserve flow's plan rules (MESITA-5383, porting the web's
// lib/reserve-plan.ts + lib/plan-perks.ts + lib/reset-day.ts, MESITA-4393):
// how many reservations are left this month, and when Pro would unblock a
// capped guest. Pure, so the money path is tested without the screen
// (reserve-plan.test.ts).
//
//   capApplies   no live table here (a change never counts), the server
//                sent both flags (an old EF fails open) and the admin
//                testing switch is off
//   offerPro     Free, no operator cap, used < Pro's cap, none left
//   blocked      none left and the cap applies
//
// The server still enforces the cap at submit
// (consumer-web-create-reservation); every rule here fails open.
//
// Mobile has no Stripe Checkout session to read back (no `?plan=cs_…`
// return marker: the app has no page for Stripe to redirect to, so Checkout
// opens in the in-app browser sheet and the app re-reads the plan once it
// closes — api.ts's getPlan, driven from the screen, not this file).

// Free 3, Pro 10 (apps/web-consumer/src/lib/plan-perks.ts; keep both files
// in step — supabase/supabase/functions/_shared/reservations/reservation-cap.ts is the
// one the server actually enforces).
export const FREE_RESERVATIONS_PER_MONTH = 3;
export const PRO_RESERVATIONS_PER_MONTH = 10;
export const PRO_PRICE_CENTS = 100; // US$1 a month since MESITA-5135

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
export function flagsPresent(view: GuestPlanView | null): boolean {
  return (
    !!view &&
    typeof view.cap_lifted === "boolean" &&
    typeof view.cap_override === "boolean"
  );
}

export function left(view: GuestPlanView): number {
  return Math.max(view.cap - view.used, 0);
}

/** The one gate for every count, notice, offer and disabled Reserve. */
export function capApplies(args: {
  view: GuestPlanView | null;
  checking: boolean;
  hasLiveTable: boolean;
}): boolean {
  const { view } = args;
  return (
    !args.checking &&
    !args.hasLiveTable &&
    flagsPresent(view) &&
    view!.cap_lifted === false
  );
}

/** None left. Only meaningful when capApplies. */
export function blocked(view: GuestPlanView | null): boolean {
  return flagsPresent(view) && view!.cap_lifted === false && left(view!) === 0;
}

/** Pro would unblock this guest: offer it. */
export function offerPro(view: GuestPlanView | null): boolean {
  return (
    blocked(view) &&
    view!.plan === "free" &&
    view!.cap_override === false &&
    view!.used < PRO_RESERVATIONS_PER_MONTH
  );
}

/** "More on {resetDay()}." — the next calendar month's start, in Mesita's
 *  timezone (apps/web-consumer/src/lib/reset-day.ts). */
export function resetDay(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  return new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
