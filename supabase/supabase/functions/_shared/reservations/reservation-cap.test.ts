// Run: deno test --allow-read supabase/functions/_shared/reservations/reservation-cap.test.ts
//
// Me › Plan tells a guest how many reservations Free allows a month. That
// number is typed in web-consumer (it cannot import from here), so the cap and
// the page are one edit away from disagreeing: someone raises the cap, the page
// keeps promising 10, and a guest plans around a limit that no longer exists.
//
// This is the REQUIRED gate for it: supabase.yml path-filters to
// apps/web-consumer/src/**, so it runs on a PR that touches only the page,
// while web-consumer's own CI is not a required check. It pins the constant
// AND that the page renders from that constant — a literal typed straight into
// the page would otherwise slip past a test that only reads the constant.

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  MONTHLY_RESERVATION_CAP,
  monthlyReservationCap,
  readCapOverride,
  RESERVATION_CAP_BY_PLAN,
  RESERVATION_CAP_OVERRIDE_MAX,
} from "./reservation-cap.ts";

const WEB_SRC = new URL("../../../../../apps/web-consumer/src/", import.meta.url);

// Comments may quote a number or a name; code is what ships.
const withoutComments = (src: string) =>
  src
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");

async function read(rel: string): Promise<string> {
  return withoutComments(await Deno.readTextFile(new URL(rel, WEB_SRC)));
}

Deno.test("Me › Plan's Free limit equals the cap the server enforces", async () => {
  const perks = await read("lib/plan-perks.ts");
  const m = perks.match(/export const FREE_RESERVATIONS_PER_MONTH\s*=\s*(\d+)\s*;/);
  if (!m) {
    throw new Error(
      "`export const FREE_RESERVATIONS_PER_MONTH = <integer>;` not found in " +
        "apps/web-consumer/src/lib/plan-perks.ts (moved or retyped?)",
    );
  }
  assertEquals(
    Number(m[1]),
    MONTHLY_RESERVATION_CAP,
    "plan-perks.ts's FREE_RESERVATIONS_PER_MONTH must equal MONTHLY_RESERVATION_CAP",
  );
});

// The line's words live in plan-words.ts, which PlanModal and /me/plan's
// loading.tsx both read (MESITA-2701), so that is where the constant must be.
Deno.test("Me › Plan builds that line from the constant, never a typed number", async () => {
  const words = await read("components/consumer/me/plan-words.ts");
  assert(
    words.includes('from "@/lib/plan-perks"') &&
      // The line is the catalog's (MESITA-5819): its key, counted by the constant.
      words.includes('perk: { key: "me.plan.reservationsPerMonth", count: FREE_RESERVATIONS_PER_MONTH }'),
    "plan-words.ts must import FREE_RESERVATIONS_PER_MONTH and render it in the reservations line",
  );
  for (const rel of ["me/plan-words.ts", "me/PlanModal.tsx"]) {
    assertEquals(
      (await read(`components/consumer/${rel}`)).match(/\d+\s+reservations/g),
      null,
      `${rel} must not type a reservation count; it comes from plan-perks.ts`,
    );
  }
});

// ── The cap lookup (MESITA-2555): it gates every reservation a guest makes. ──

Deno.test("the cap is the plan's: Free 3, Pro (stored 'premium') 10, anything else Free", () => {
  assertEquals(monthlyReservationCap({ plan: "free" }), 3);
  assertEquals(monthlyReservationCap({ plan: "premium" }), 10);
  assertEquals(monthlyReservationCap({ plan: "pro" }), 3);
  assertEquals(monthlyReservationCap({}), 3);
  assertEquals(monthlyReservationCap(null), MONTHLY_RESERVATION_CAP);
  assertEquals(RESERVATION_CAP_BY_PLAN.free, MONTHLY_RESERVATION_CAP);
  assert(RESERVATION_CAP_BY_PLAN.premium > RESERVATION_CAP_BY_PLAN.free, "Pro must allow more than Free");
});

Deno.test("an operator's override wins over the plan, both ways, and 0 blocks", () => {
  assertEquals(monthlyReservationCap({ plan: "free", reservation_cap_override: 50 }), 50);
  assertEquals(monthlyReservationCap({ plan: "premium", reservation_cap_override: 2 }), 2);
  assertEquals(monthlyReservationCap({ plan: "premium", reservation_cap_override: 0 }), 0);
  assertEquals(monthlyReservationCap({ plan: "premium", reservation_cap_override: null }), 10);
});

Deno.test("a malformed override is ignored, never a bigger cap", () => {
  for (const bad of [-1, 1001, 2.5, "50", Number.NaN, Infinity]) {
    assertEquals(monthlyReservationCap({ plan: "free", reservation_cap_override: bad }), 3);
    assertEquals(readCapOverride(bad), null);
  }
  assertEquals(readCapOverride(RESERVATION_CAP_OVERRIDE_MAX), RESERVATION_CAP_OVERRIDE_MAX);
});

Deno.test("Me › Plan's Pro number equals the Pro cap the server enforces", async () => {
  const perks = await read("lib/plan-perks.ts");
  const m = perks.match(/export const PRO_RESERVATIONS_PER_MONTH\s*=\s*(\d+)\s*;/);
  if (!m) {
    throw new Error(
      "`export const PRO_RESERVATIONS_PER_MONTH = <integer>;` not found in " +
        "apps/web-consumer/src/lib/plan-perks.ts (moved or retyped?)",
    );
  }
  assertEquals(Number(m[1]), RESERVATION_CAP_BY_PLAN.premium);
  const words = await read("components/consumer/me/plan-words.ts");
  assert(
    words.includes('perk: { key: "me.plan.reservationsPerMonth", count: PRO_RESERVATIONS_PER_MONTH }'),
    "plan-words.ts must render the Pro line from PRO_RESERVATIONS_PER_MONTH",
  );
});

// Pro's price (MESITA-3870): the page prints PRO_PRICE_CENTS from plan-perks.ts,
// the Checkout charges guest-plan.ts's. One number.
Deno.test("Me › Plan's Pro price equals the price Checkout charges", async () => {
  const { PRO_PRICE_CENTS } = await import("../consumers/guest-plan.ts");
  const perks = await read("lib/plan-perks.ts");
  const m = perks.match(/export const PRO_PRICE_CENTS\s*=\s*(\d+)\s*;/);
  if (!m) throw new Error("`export const PRO_PRICE_CENTS = <integer>;` not found in plan-perks.ts");
  assertEquals(Number(m[1]), PRO_PRICE_CENTS);
});
