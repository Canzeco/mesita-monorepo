import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { GuestPlan } from "@/lib/guest-standing";
import {
  FREE_RESERVATIONS_PER_MONTH,
  PRO_PRICE_CENTS,
  PRO_RESERVATIONS_PER_MONTH,
} from "@/lib/plan-perks";

// Me › Plan's words, row by row. PlanModal draws them, and so does /me/plan's
// loading.tsx. A PLAIN MODULE, NOT PlanModal's: the fallback is a server
// component, and a value it imports from a "use client" file arrives as a
// client reference, not the words.
//
// ONE CAPABILITY (Pato, 2026-11-14, MESITA-3870: "2 Reservations per month is
// Free. 10 Reservations per month if Pro. thats it. and make it 2 dollar per
// month ... only that capability for the moment nothing else"): each plan is
// its reservations a month and its price. The MCP perk left with it, and
// came back on Pro as a Soon line (MESITA-3881, Pato: "mention MCP also but
// with soon"). MCP shipped on Me › Integrations for an hour (MESITA-3971)
// and came back here as Soon (MESITA-3976, Pato: "I don't really want an MCP
// rn. just leave it as soon in the pro plan").

// IN THE GUEST'S LANGUAGE (MESITA-5819): a perk is its catalog key and
// count (`me.plan.*`), read where it is drawn; the plan's name and its price
// stay as they are.
export type PlanRowWords = {
  title: string;
  /** The price line. */
  price: string;
  /** The one capability: its catalog key and the number it counts. */
  perk: { key: string; count: number };
  /** Perks not built yet, each with a Soon mark: [big word, the rest], as
   *  catalog keys. */
  soonPerks?: ReadonlyArray<readonly [string, string]>;
};

/** A plan price in the one money format (MESITA-5615, Genesis Rule 4):
 *  "US$2" for whole dollars, "US$2.50" otherwise. */
export function dollars(cents: number): string {
  return moneyLabel(cents, "USD");
}

// The currency is named (MESITA-3887, Pato: "mention usd"): every other
// amount in the app is pesos ("MX$1,000"), so a bare "$1" read as pesos.
// The prefix names it, as on every other amount: "US$1 a month".
export const PRO_PRICE_LINE = `${dollars(PRO_PRICE_CENTS)} a month`;

export const PLAN_ROWS: Record<GuestPlan, PlanRowWords> = {
  free: {
    title: "Free",
    // "US$0", not "Free" twice on one row (MESITA-4359, decision 7A); built,
    // never typed, like Pro's (class-plan.test.tsx bars a typed price).
    price: dollars(0),
    perk: { key: "me.plan.reservationsPerMonth", count: FREE_RESERVATIONS_PER_MONTH },
  },
  premium: {
    title: "Mesita One",
    price: PRO_PRICE_LINE,
    // No "Max" since MESITA-4359 (11A); "reservations per month", not
    // "reservation tickets a month", since MESITA-4388 (Pato: "simple
    // language. reservations per month").
    perk: { key: "me.plan.reservationsPerMonth", count: PRO_RESERVATIONS_PER_MONTH },
    // Better prepay rates in place of MCP (Pato, 2026-11-26, MESITA-5007:
    // "write better prepay rates as fake perk"): nothing grants it yet, so
    // it keeps the Soon mark MCP had. The MCP connector is back beside it,
    // also Soon (Pato, 2026-11-28, MESITA-5135: "both keep better prepayment
    // rates as Soon; and also MCP connector as Soon").
    soonPerks: [
      ["me.plan.soon.prepayBig", "me.plan.soon.prepayRest"],
      ["me.plan.soon.mcpBig", "me.plan.soon.mcpRest"],
    ],
  },
};
