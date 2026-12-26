// One QR (MESITA-8039; Pato, 2026-12-26): a paid bill counts today's visit on
// the guest's card at that place, with no second scan. The guest shows one
// QR, the Pay Bill one, and the card follows.
//
// WHERE IT RUNS. After the answer, in the background, from every path that
// can turn a bill paid (the guest's Pay, the waiter's Receive, Business'
// cash Received, a card charge settling): the same four that push bill_paid.
// It never fails a payment and never changes its answer: a fault here is
// logged and the bill stays paid.
//
// THE RULES ARE THE CARD'S OWN. reward_visit decides what counts: one visit a
// day on the place's calendar, nothing on a full card. So a bill paid and a
// card scanned the same day are one visit, whichever came first, and asking
// twice for the same bill counts once.
//
// WHO GETS A CARD. A guest with the card: the visit counts. A guest without
// one gets the card by paying, when their profile holds what joining needs
// (a first name and a year of birth: the age floor is the join door's and
// stays). A guest who left stays left: paying never brings a card back. The
// test guest holds no card. Where Rewards is off, nothing is read or written
// beyond the bill and the switch.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readEFEnv } from "../core/auth.ts";
import { checkTestGuest } from "../core/test-guest.ts";
import { isUuid } from "../places/place-id.ts";
import { cardCodeSecret } from "./card-code.ts";
import { readRewardsGate } from "./gate.ts";
import { readJoinProfile } from "./guests.ts";
import { passChanged } from "./pass-notify.ts";
import { callRewardRpc, type MembershipRow, profileMissing, readMembership } from "./rewards.ts";

type PaidBill = { consumer_id: string; place_id: string; status: string };
type Guest = { first_name?: unknown; birth_year?: unknown; is_test_guest?: unknown };

export type BillVisitDeps = {
  readBill: (billId: string) => Promise<PaidBill | null>;
  /** Whether Rewards is on at the place; null when that could not be read. */
  rewardsOn: (placeId: string) => Promise<boolean | null>;
  readMembership: (placeId: string, consumerId: string) => Promise<Pick<MembershipRow, "id" | "left_at"> | null>;
  readGuest: (consumerId: string) => Promise<Guest | null>;
  /** Whether the key that signs card codes is set: no card is made that nobody can sign. */
  secretSet: () => boolean;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** The card changed: its wallet passes follow. */
  changed?: (membershipId: string) => void;
};

/** What a paid bill did to the card. The first four are reward_visit's own. */
export type BillVisitOutcome =
  | "counted" | "filled" | "already_today" | "full"
  | "no_bill" | "not_paid" | "unread" | "off" | "left" | "test_guest" | "no_profile" | "not_ready" | "no_card";

const COUNTS: readonly string[] = ["counted", "filled", "already_today", "full"];

/** The card of a guest who has none yet, or why they get none. */
async function joinByPaying(deps: BillVisitDeps, bill: PaidBill): Promise<string | BillVisitOutcome> {
  const guest = await deps.readGuest(bill.consumer_id);
  if (guest?.is_test_guest === true) return "test_guest";
  if (profileMissing(guest).length) return "no_profile";
  if (!deps.secretSet()) return "not_ready";
  const r = await deps.rpc("reward_join", { p_place_id: bill.place_id, p_consumer_id: bill.consumer_id });
  return typeof r.membership_id === "string" && (r.outcome === "joined" || r.outcome === "already") ? r.membership_id : "no_card";
}

/** Count the visit a paid bill is. Every write is one reward_join at most, then one reward_visit. */
export async function billVisit(deps: BillVisitDeps, billId: string): Promise<BillVisitOutcome> {
  const bill = await deps.readBill(billId);
  if (!bill) return "no_bill";
  if (bill.status !== "paid") return "not_paid";
  const on = await deps.rewardsOn(bill.place_id);
  if (on === null) return "unread";
  if (!on) return "off";
  const card = await deps.readMembership(bill.place_id, bill.consumer_id);
  if (card?.left_at) return "left";
  const membershipId = card ? card.id : await joinByPaying(deps, bill);
  if (!isUuid(membershipId)) return membershipId as BillVisitOutcome;
  const r = await deps.rpc("reward_visit", { p_membership_id: membershipId, p_place_id: bill.place_id, p_scanner_id: null });
  const outcome = String(r.outcome);
  if (outcome === "counted" || outcome === "filled") deps.changed?.(membershipId);
  if (COUNTS.includes(outcome)) return outcome as BillVisitOutcome;
  if (outcome === "left") return "left";
  return "no_card";
}

/** The door against the database. */
function billVisitDeps(admin: SupabaseClient): BillVisitDeps {
  return {
    readBill: async (billId) => {
      const { data, error } = await admin.from("pay_bills").select("consumer_id, place_id, status").eq("id", billId).maybeSingle();
      if (error) throw new Error(`bill_visit_bill_read: ${error.message}`);
      return data as PaidBill | null;
    },
    rewardsOn: async (placeId) => (await readRewardsGate(admin, placeId))?.on ?? null,
    readMembership: (placeId, consumerId) => readMembership(admin, { placeId, consumerId }),
    // The join door's own two reads: the profile, and whether this is the test guest.
    readGuest: async (consumerId) => {
      const [profile, test] = await Promise.all([readJoinProfile(admin, consumerId), checkTestGuest(admin, consumerId, "uncounted")]);
      return profile ? { ...profile, is_test_guest: test.testGuest } : null;
    },
    secretSet: () => cardCodeSecret() !== null,
    rpc: (fn, args) => callRewardRpc(admin, fn, args),
    changed: (membershipId) => {
      const env = readEFEnv();
      if (env.ok) passChanged({ fnName: "bill-visit", env: env.env, admin }, { id: membershipId });
    },
  };
}

/** Count the visit of the paid bill `billId`. Never throws: the bill is paid whatever happens here. */
export async function countBillVisit(admin: SupabaseClient, billId: string): Promise<void> {
  try {
    if (!isUuid(billId)) return;
    const outcome = await billVisit(billVisitDeps(admin), billId);
    console.log("[bill-visit]", JSON.stringify({ bill_id: billId, outcome }));
  } catch (err) {
    console.error("[bill-visit]", JSON.stringify({ bill_id: billId, error: err instanceof Error ? err.message : String(err) }));
  }
}
