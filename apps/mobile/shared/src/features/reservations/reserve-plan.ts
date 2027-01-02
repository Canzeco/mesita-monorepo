// The guest's month of reservations (MESITA-5383, MESITA-4393): how many are
// left and when the cap blocks. Pure, so the gate is tested without the screen
// (reserve-plan.test.ts).
//
//   capShown     the server sent its flag (a failed settings read leaves it
//                out) and the limit is on (cap_lifted: Admin › Settings ›
//                Reservations)
//   capApplies   that, with no live table here (one table a place)
//   blocked      none left and the cap applies
//
// The server still enforces the cap at submit
// (consumer-reservation-create); every rule here fails open.

/** What consumer-plan-get answers. */
export type GuestPlanView = {
  cap: number;
  used: number;
  cap_lifted?: boolean;
  test_call?: boolean;
};

export function left(view: GuestPlanView): number {
  return Math.max(view.cap - view.used, 0);
}

/** There is a count to show: MonthBar's gate. */
export function capShown(view: GuestPlanView | null): boolean {
  return view?.cap_lifted === false;
}

/** The one gate for every notice and disabled Reserve. */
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

/** "More on {resetDay()}." — the next calendar month's start, in Mesita's
 *  timezone. `locale` writes it in
 *  the guest's language ("1 dic", MESITA-5833); English by default. */
export function resetDay(locale = "en"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  return new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString(locale === "en" ? "en-US" : locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
