// MESITA-1602 — no Edge Function may query a table the schema no longer has.
//
// `public.places` was renamed to `place_profiles` by MESITA-1593. The sweep in
// #1557 caught 29 call sites and missed one, because that one did not exist
// when the branch was cut: it arrived on main separately with a MESITA-1598
// reader (since deleted) while the sweep was in flight. Nothing re-checked the sweep
// at merge time, so `discovery-place.ts` shipped a `.from("places")` against a
// dropped table and every discovery ranking read threw 42P01.
//
// A rename across two PRs is only complete against the commit it was written
// on. This test is the thing that re-checks it at merge time.
//
// WHY A NAME LIST AND NOT A SCHEMA DIFF. The complete version asserts every
// `.from("x")` resolves to a table the replayed migrations actually create,
// which pgTAP is positioned to do since it already replays from scratch. That
// is worth building (MESITA-1602 describes it) but it is not what a live
// outage needs first, and a half-right schema parser that false-positives
// would block the whole fleet. This list is exact, and cannot misfire.
//
// MESITA-1590 landed: `projects` -> `places` and its six children -> `place_*`.
// `places` came OUT of this list here for exactly the reason the note above
// predicted — it is a real table again, under new ownership — and the seven
// names it just vacated go IN, so this guard keeps catching the MESITA-1602
// failure class against the new names instead of quietly going blind.
//
// MESITA-1857: `place_super_categories` -> `place_families`. The name goes in
// here for the same reason `projects` did — a `.from("place_super_categories")`
// that survives the sweep 42P01s at run time and nowhere else.
//
// MESITA-1892 removed the organization layer, and this guard meets BOTH of its
// halves at once. The five organization tables go IN. And `place_payment_accounts`
// comes OUT: it was retired with the MESITA-1590 rename and is a real table again
// under new ownership — the Partner account hangs off the PLACE now — so it joins
// `places` and `managers` in LIVE_AGAIN, which is the mechanism this file already
// has for exactly that. A recycled name left in DROPPED_TABLES would fail every
// call site that legitimately reads it.
//
// MESITA-1719: the seven were a floor, not the set. The criterion below is
// every public relation that migrations created, renamed-from, or dropped
// and that is not in live `pg_class` (tables + views — PostgREST `.from()`
// 42P01s both). Derived 2026-09-12 from repo migrations vs the cloud catalog.
// Recycled names (`places`, `managers`) stay out: they are live again.
//
// MESITA-2091 — the First Stage cut. Thirty tables go IN: claims and members,
// verification, plans and memberships, visit tickets and their children,
// Credits, Stripe, classes, consumer connectors, place API keys, field
// proposals and favorites. Two of them, `managers` and
// `place_payment_accounts`, come OUT of LIVE_AGAIN on the way: they were
// recycled once and are now dropped for good, so a `.from()` on either is
// the MESITA-1602 failure again. `places` is still live and stays recycled.
//
// MESITA-5451: `reservation_tickets` -> `reservations`. The old name goes IN;
// `reservations`, dropped long ago, is recycled and joins LIVE_AGAIN.
//
// MESITA-7443 brought `organizations` back as a name over places; MESITA-7556
// dropped it again with `organization_places`. Both are IN.
//
// MESITA-2144 — the residue cut. `place_name_history` goes IN ahead of its
// drop: admin-places-search lost its free-text mode, the only reader, so
// the table can leave the schema once that Edge Function has redeployed.

import { assertEquals } from "jsr:@std/assert@1";

/** Renamed or dropped, and NOT currently recreated under the same name. */
const DROPPED_TABLES = [
  "account_invites",
  "accounts",
  "app_settings",
  "bench_restaurants",
  "bench_results",
  "business_invites",
  "business_plans",
  "businesses",
  "classes",
  "consumer_bill_closures", // MESITA-7633: nothing ever closed a bill into it
  "consumer_code_counter", // MESITA-5453: consumer_code_seq
  "consumer_connectors",
  "consumer_invite_codes",
  "consumer_mcp_tokens",
  "consumer_pay_notifications",
  "consumer_plans",
  "consumer_review_claims",
  "consumer_subscriptions",
  "consumer_suspensions", // MESITA-7614: no guest was ever suspended
  "coupons",
  "credit_gift_redeem_events",
  "credit_gifts",
  "credit_ledger",
  "credit_lots",
  "favorites",
  "guest_make_goods",
  // MESITA-5452: pay_bills absorbed the attempt and the paid tab; pay_guest_codes is pay_codes.
  "guest_pay_attempts",
  "guest_suspensions", // MESITA-5453: consumer_suspensions
  "guest_ticket_closures", // MESITA-5453: consumer_bill_closures
  "guests",
  "house_credits_contracts",
  "manager_invites",
  "managers",
  "membership_plans",
  "membership_strikes",
  "membership_tiers",
  "org_plans",
  "organization_guest_customers",
  "organization_invites",
  "organization_members",
  "organization_payment_accounts",
  "organization_places",
  "organizations",
  "partner_codes", // MESITA-8202: Referrals is gone
  "partner_commissions", // MESITA-8202
  "partner_memberships",
  "partners", // MESITA-8202
  "pay_guest_codes",
  "pay_tabs",
  "place_api_keys",
  // The business plan (pledges, paid periods) and Mesita's fee invoice left
  // whole with MESITA-5423: Mesita never bills a place.
  "place_backings",
  "place_cashback_settings", // MESITA-7897: every place reads cashback_defaults
  "place_categories", // MESITA-7997: one row, `undefined`; the taxonomy trigger knows the word
  "place_charge_tries", // MESITA-7285: the charge throttle, unwritten since place charges left
  // The discount product (MESITA-3202) left whole with MESITA-3299.
  "place_charges",
  "place_code_tries",
  "place_codes",
  "place_fee_invoices",
  "place_fee_lines",
  "place_field_proposals",
  "place_guest_customers",
  "place_managers", // renamed place_members (MESITA-5450)
  "place_name_history",
  "place_notices", // MESITA-8202: Rewards is gone
  "place_partner_codes", // MESITA-8202
  "place_payment_settings", // MESITA-5450: a place is places + four 1:1 tables; the views are gone
  "place_plans",
  "place_premier_periods",
  "place_profiles", // MESITA-5450: a place is places + four 1:1 tables; the views are gone
  "place_profiles_5450_backup", // MESITA-5450: a place is places + four 1:1 tables; the views are gone
  "place_refund_guests", // MESITA-7114: Mesita makes no refunds
  "place_refunds", // MESITA-7114: Mesita makes no refunds
  "place_rewards", // MESITA-8202: Rewards is gone
  "place_strikes",
  "place_subscriptions",
  "place_super_categories",
  "place_verifications",
  "place_visit_codes",
  "place_visits", // MESITA-8202
  "place_waiter_codes", // MESITA-6306: waiter codes are gone
  "place_waiter_phones", // MESITA-7119: any phone that scans the QR takes the payment
  "place_waiters",
  "plans",
  "playground_reservations",
  "premier_code_attempts",
  "premier_code_redemptions",
  "premier_codes",
  "premier_customers", // MESITA-5453: consumer_stripe_customers
  "profiles", // MESITA-5450: a place is places + four 1:1 tables; the views are gone
  "project_invites",
  "project_members",
  "project_plans",
  "project_roles",
  "project_strikes",
  "project_subscriptions",
  "project_verifications",
  "projects",
  "projects_view",
  "refund_requests",
  // MESITA-5451: renamed to `reservations` (which is live again, below).
  "reservation_tickets",
  "reward_card_pictures", // MESITA-8202
  "reward_events", // MESITA-8202
  "reward_memberships", // MESITA-8202
  "reward_pass_devices", // MESITA-8202
  "reward_rules",
  "saved_places",
  "saved_venues",
  "scheduled_project_creations",
  "scheduled_unit_creations",
  // MESITA-4318: the call-me sign-in pick. sign_in_codes left in 20261109010000.
  "sign_in_calls",
  "sign_in_codes",
  "staff_invites",
  "staff_whatsapp_messages",
  "staff_whatsapp_sessions",
  // Instagram Stories left whole with MESITA-4766.
  "story_mentions",
  "stripe_events",
  "ticket_check_events",
  "ticket_reports",
  "ticket_reviews",
  "tickets",
  "units",
  "venue_categories",
  "venue_media_assets",
  "venue_members",
  "venue_roles",
  "venue_tags",
  "venue_verifications",
  "venues",
  // VIP left whole with MESITA-5458.
  "vip_invitation_attempts",
  "vip_invitation_codes",
  "vip_partners",
  "visit_member_tries",
  "visit_ticket_payments",
  "visit_tickets",
  "wallet_gift_code_tries",
  "wallet_house_cards",
  "wallet_refund_attempts", // MESITA-7114: Mesita makes no refunds
] as const;

/** Ordinary words a new call site could reach for — the MESITA-1719 holes. */
const MUST_COVER = [
  "guests",
  "tickets",
  "units",
  "venue_categories",
  "venue_media_assets",
  "venue_members",
  "venue_roles",
  "venue_tags",
  "venues",
] as const;

/** Recycled: vacated once, then recreated. Must never re-enter the list.
 *  `place_payment_accounts` is back a second time (MESITA-3296: Business ›
 *  Payments connects the place's Stripe account). `place_rewards` and
 *  `place_visits` came back for Rewards (MESITA-7702) and are dropped again. */
const LIVE_AGAIN = ["places", "place_payment_accounts", "place_members", "reservations"] as const;

const FUNCTIONS_DIR = new URL("../../", import.meta.url).pathname;

function edgeFunctionSources(): string[] {
  const out: string[] = [];
  for (const entry of Deno.readDirSync(FUNCTIONS_DIR)) {
    if (!entry.isDirectory) continue;
    for (
      const file of walk(`${FUNCTIONS_DIR}${entry.name}`)
    ) out.push(file);
  }
  return out;
}

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const e of Deno.readDirSync(dir)) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory) found.push(...walk(p));
    else if (p.endsWith(".ts")) found.push(p);
  }
  return found;
}

Deno.test("DROPPED_TABLES is the unique sorted retired-name set", () => {
  const sorted = [...DROPPED_TABLES].sort();
  assertEquals([...DROPPED_TABLES], sorted);
  assertEquals(new Set(DROPPED_TABLES).size, DROPPED_TABLES.length);
});

Deno.test("DROPPED_TABLES covers the names the 7-name list missed", () => {
  const names = new Set<string>(DROPPED_TABLES);
  const missing = MUST_COVER.filter((n) => !names.has(n));
  assertEquals(missing, [], `DROPPED_TABLES is missing: ${missing.join(", ")}`);
  const recycled = LIVE_AGAIN.filter((n) => names.has(n));
  assertEquals(
    recycled,
    [],
    `these names are live again and must stay out of DROPPED_TABLES: ${
      recycled.join(", ")
    }`,
  );
});

Deno.test("no Edge Function queries a table the schema no longer has", () => {
  const offenders: string[] = [];

  for (const path of edgeFunctionSources()) {
    // The guards name the dropped tables on purpose; neither is a caller.
    // This file lists them in DROPPED_TABLES, and `no-organization-layer.test.ts`
    // carries a literal `.from("organizations")` as the fixture that proves its
    // own call-shape regex still fires — the one string in the repo that must
    // look exactly like the thing being hunted. Mirrors that file's SELF list.
    if (
      path.endsWith("dropped-table-refs.test.ts") ||
      path.endsWith("no-organization-layer.test.ts") ||
      // Its scanner fixtures are code-shaped strings naming the old place views.
      path.endsWith("dropped-column-refs.test.ts")
    ) continue;
    const src = Deno.readTextFileSync(path);
    for (const table of DROPPED_TABLES) {
      // Match the PostgREST call shape only, so prose, comments explaining the
      // rename, and column names that merely contain the word do not trip it.
      if (new RegExp(`\\.from\\(\\s*["'\`]${table}["'\`]\\s*\\)`).test(src)) {
        offenders.push(`${path.replace(FUNCTIONS_DIR, "")} -> .from("${table}")`);
      }
    }
  }

  assertEquals(
    offenders,
    [],
    `These call a dropped table and will throw 42P01 at runtime:\n  ${
      offenders.join("\n  ")
    }\n\nIf a name in DROPPED_TABLES has been recreated, remove it from that list in the same PR.`,
  );
});
