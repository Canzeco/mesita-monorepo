// The reserve flow's plan rules (MESITA-5383, porting the web's
// lib/reserve-plan.ts + lib/plan-perks.ts + lib/reset-day.ts, MESITA-4393):
// how many reservations are left this month and when the cap blocks. Pure,
// so the gate is tested without the screen (reserve-plan.test.ts). The web's
// offerPro is not ported (MESITA-5870): the app never sells Mesita One.
//
//   capApplies   no live table here (a change never counts), the server
//                sent both flags (an old EF fails open) and the admin
//                testing switch is off
//   blocked      none left and the cap applies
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

/** "More on {resetDay()}." — the next calendar month's start, in Mesita's
 *  timezone (apps/web-consumer/src/lib/reset-day.ts). `locale` writes it in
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
