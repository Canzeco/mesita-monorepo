// The test guest (MESITA-4931): the account the app's end-to-end flows and the
// store reviewers sign in with. Its code is written down outside Mesita, so
// the backend limits it: consumers.is_test_guest, read by the guest doors in
// request.ts. It holds no money, reserves only at a place marked
// places.is_test_place, shows in nobody's Social (consumer_social_level) and
// counts in no place's views.
//
// Every consumer-* function has one rule here (test-guest.test.ts walks
// the folder). Only a rule other than "open" costs the flag read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "./http.ts";

/** open        the test guest is like anyone
 *  buy · pay · credit   refused at the door
 *  sign        refused: it is no one, so it signs nothing
 *  account     refused: a deleted account would sign in again unflagged
 *  reserve     the handler asks refuseOutsideTestPlace
 *  uncounted   the handler writes nothing a place or another guest sees */
export type TestGuestRule = "open" | "buy" | "pay" | "credit" | "sign" | "account" | "reserve" | "uncounted";

export const TEST_GUEST_RULES: Record<string, TestGuestRule> = {
  "consumer-card-add": "buy",
  "consumer-loyalty-card-add": "open",
  // MESITA-8062, Mesita Mini: the test guest's own places. Adding one gives it
  // the credits card and never a visits card, which would count in Members.
  "consumer-my-places-list": "open",
  "consumer-my-place-add": "uncounted",
  "consumer-my-place-remove": "open",
  "consumer-bill-answer": "pay",
  "consumer-memo-ask": "open",
  "consumer-person-block": "uncounted",
  // MESITA-5145: the Pay Bill offer's Prepay; the test guest can buy none.
  "consumer-voucher-buy": "buy",
  "consumer-plan-cancel": "open",
  "consumer-reservation-cancel": "open",
  "consumer-voucher-cancel": "open",
  // MESITA-6542: a bid is a purchase the place charges at Accept; the test
  // guest sends none. Changing the card on, cancelling and listing its
  // (absent) bids is harmless.
  "consumer-bid-send": "buy",
  "consumer-bid-card": "open",
  "consumer-bid-cancel": "open",
  "consumer-bids-list": "open",
  "consumer-gift-claim": "credit",
  // MESITA-8110, Quick Checkout: the test guest holds no credit, so it takes
  // no voucher. The other four read no session: nobody is signed in there.
  "consumer-voucher-link-claim": "credit",
  "consumer-voucher-link-get": "open",
  "consumer-voucher-quick-start": "open",
  "consumer-voucher-quick-get": "open",
  "consumer-voucher-quick-email-set": "open",
  // MESITA-7125: the test guest is nobody's guarantor; reading a link is harmless.
  "consumer-guarantor-link-get": "open",
  "consumer-guarantor-sign": "sign",
  "consumer-guarantor-debt-get": "open",
  "consumer-guarantor-debt-start": "buy",
  "consumer-instagram-claim": "open",
  "consumer-reservation-confirm": "reserve",
  // MESITA-5180: a paid place add (platform Checkout); the test guest pays
  // for none.
  "consumer-place-create": "open",
  "consumer-reservation-create": "reserve",
  "consumer-account-delete": "account",
  "consumer-express-pay-setup": "buy",
  "public-calendar-feed-get": "open",
  "public-capabilities-get": "open",
  "consumer-calendar-link-get": "open",
  "consumer-gift-link-get": "open",
  "consumer-gift-preview-get": "open",
  "consumer-pay-code-get": "pay",
  "consumer-pay-place-name-get": "open",
  "consumer-payment-get": "open",
  "consumer-person-get": "open",
  "consumer-place-get": "open",
  "consumer-plan-get": "open",
  "consumer-premier-refill-get": "open",
  "consumer-place-create-get": "open",
  // MESITA-5716: a partner-code check reads and writes nothing to a purchase.
  "consumer-partner-code-check": "open",
  // MESITA-5722: the test guest opens no Stripe account to receive money;
  // reading its (absent) partner state is harmless.
  "consumer-partner-get": "open",
  // MESITA-5743: the test guest is never a partner, so it makes no code;
  // its (empty) lists are harmless to read.
  "consumer-partner-code-create": "credit",
  "consumer-partner-purchases-list": "open",
  "consumer-partner-payouts-list": "open",
  // MESITA-7129: nobody sends the test guest money; reading its (absent)
  // bank account is harmless.
  "consumer-payout-account-start": "credit",
  "consumer-payout-account-get": "open",
  "consumer-profile-get": "open",
  "consumer-bill-get": "open",
  "consumer-voucher-purchase-get": "open",
  "consumer-wallet-get": "open",
  "consumer-activity-list": "open",
  "consumer-cards-list": "open",
  "consumer-catalog-list": "open",
  "consumer-notifications-list": "open",
  "consumer-pay-places-list": "open",
  "consumer-places-list": "open",
  "consumer-reservations-list": "open",
  "consumer-saved-places-list": "open",
  "consumer-saved-addresses-list": "open",
  "consumer-saved-address-save": "open",
  "consumer-visits-list": "open",
  "consumer-vouchers-list": "open",
  // An ad counter, not a view; counted once per viewer (MESITA-6159).
  "consumer-premier-ad-record": "open",
  "consumer-impressions-record": "uncounted",
  "consumer-push-register": "uncounted",
  "consumer-card-remove": "open",
  "consumer-loyalty-card-remove": "open",
  "consumer-person-report": "uncounted",
  "consumer-place-report": "uncounted",
  "consumer-report-send": "uncounted",
  "consumer-geocode-reverse": "open",
  "consumer-gift-send": "credit",
  "consumer-pay-method-set": "open",
  "consumer-phone-signin": "open",
  "consumer-plan-start": "buy",
  "consumer-premier-refill-start": "buy",
  // MESITA-6467: says what an Upgrade press leads to; buys nothing.
  "consumer-premier-upgrade-start": "open",
  "consumer-place-create-start": "buy",
  // MESITA-7583: an Apple or Google in-app purchase.
  "consumer-store-purchase-verify": "buy",
  // MESITA-6612: the guest web's add with no sign-in reads no session, so no
  // guest (test or not) is ever known there.
  "consumer-place-create-anonymous-start": "open",
  // MESITA-7445: mesita.ai's Contact form reads no session.
  "consumer-contact-send": "open",
  "consumer-place-create-anonymous-get": "open",
  // MESITA-6904: the guest web's Premier with no sign-in reads no session either.
  "consumer-premier-anonymous-start": "open",
  "consumer-premier-anonymous-get": "open",
  // MESITA-7421: the app's own words; it reads no session.
  "consumer-texts-get": "open",
  "consumer-places-suggest": "open",
  "consumer-gift-take-back": "credit",
  "consumer-activity-track": "uncounted",
  "consumer-event-track": "open",
  "consumer-place-share-track": "uncounted",
  // MESITA-5060: a code and an open of a link name no place's numbers.
  "consumer-share-code-get": "open",
  "consumer-share-open-track": "open",
  "consumer-profile-update": "open",
  "consumer-push-unregister": "uncounted",
  "consumer-reservation-update": "reserve",
  // MESITA-7703 (Rewards): the test guest holds no card, so it counts in no
  // place's Members and no scan can count its visits.
  "consumer-reward-card-get": "open",
  "consumer-reward-join": "uncounted",
  "consumer-reward-leave": "open",
  // MESITA-7706: the test guest holds no card, so there is no pass to make;
  // Apple Wallet's own calls carry no guest at all.
  "consumer-reward-pass-get": "open",
  "public-reward-pass-serve": "open",
};

const REFUSALS: Partial<Record<TestGuestRule, string>> = {
  buy: "This is a test account. It can't buy.",
  pay: "This is a test account. It can't pay.",
  credit: "This is a test account. It can't send or receive credit.",
  sign: "This is a test account. It can't sign.",
  account: "This is a test account. It can't be deleted.",
};

export function testGuestRule(fnName: string | undefined): TestGuestRule {
  return (fnName && TEST_GUEST_RULES[fnName]) || "open";
}

/** Whether this guest is the test guest. A failed read says no, so an outage
 *  never refuses a real guest. */
async function readTestGuest(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await admin.from("consumers").select("is_test_guest").eq("id", userId).maybeSingle();
  if (error) console.error(`[test-guest] read: ${error.message}`);
  return (data as { is_test_guest?: boolean } | null)?.is_test_guest === true;
}

/** What the door does with this guest: the refusal to send, or whether the
 *  handler must limit them. An "open" function reads nothing. */
export async function checkTestGuest(
  admin: SupabaseClient,
  userId: string,
  rule: TestGuestRule,
): Promise<{ refusal: Response | null; testGuest: boolean }> {
  if (rule === "open") return { refusal: null, testGuest: false };
  const testGuest = await readTestGuest(admin, userId);
  const error = testGuest ? REFUSALS[rule] : undefined;
  return { refusal: error ? json({ ok: false, code: "test_guest", error }, 403) : null, testGuest };
}

/** The 403 for the test guest at any place but a test one, or null. Anyone
 *  else passes with no read. An unreadable place is refused. */
export async function refuseOutsideTestPlace(
  ctx: { admin: SupabaseClient; testGuest: boolean },
  placeId: string,
): Promise<Response | null> {
  if (!ctx.testGuest) return null;
  const { data, error } = await ctx.admin.from("places").select("is_test_place").eq("id", placeId).maybeSingle();
  if (error) console.error(`[test-guest] place read: ${error.message}`);
  if ((data as { is_test_place?: boolean } | null)?.is_test_place === true) return null;
  return json({ ok: false, code: "test_guest", error: "This is a test account. It can only reserve at the test place." }, 403);
}
