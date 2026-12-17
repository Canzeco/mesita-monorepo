// Feature flags (MESITA-5537; Genesis Rule 3, O1): there is only production,
// so unfinished work ships dark behind a flag.
//
// THE one reader of public.app_config.feature_flags. The stored blob is
// { "<flag>": true }; a flag is on only when its key holds the boolean true.
// A missing key, false, a non-boolean, a missing row and a failed read all
// read as off: a flag never turns a half-built feature on by accident.
//
// The server decides. A client never reads the column or guesses: the
// Business app gets the answers from business-identity-get. The admin console
// does not flip them (MESITA-6253): a flag changes by a migration on app_config.feature_flags. Nothing is cached, so a changed flag
// reads on at the next request.
//
// Adding a flag: one entry in FLAGS, `reader: null` until a server path
// calls flagOn for it. Removing a flag: delete the entry and its flagOn calls
// in the named follow-up issue once the feature is on for good; a stored key
// that is not a flag is ignored.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

type FlagInfo = {
  /** What turning it on shows, in the console's words. */
  about: string;
  /** The server path that reads it, or null while nothing does yet. No
   *  screen shows `about` or `reader`: they are this file's notes. */
  reader: string | null;
};

/** Every flag that exists. A name that is not here is not a flag. */
export const FLAGS = {
  // Spec A1 step 2, open question 15: the credits agreement's document.
  credit_account_document: {
    about: "Business app: the credits agreement document in Onboard step 2.",
    reader: null,
  },
  // Spec H and I: Premier quotes renewals and the owner buys from the
  // Business app. The add-a-place checkout sells the place only or + Premier
  // whatever this flag says (MESITA-6697).
  genesis_premier_plans: {
    about: "Premier plans: renewals and the owner's purchase in the Business app. The add-a-place checkout sells Add place with Premier whatever this flag says.",
    reader:
      "consumer-premier-refill-start and consumer-premier-refill-get (_shared/premier/refill-checkout.ts, refill-read.ts): on, the server names each purchase new, upgrade for the difference or renew, and a place holds one open purchase per tier (MESITA-5703); business-premier-start and business-premier-get (_shared/premier/refill-checkout.ts startOwnerRefill, place-premier-read.ts): on, the owner buys, upgrades or renews from the Business app, off the start answers 404 not_available and the read is the level, the Upgrade days, the ad counts and the read-only catalog, with nothing to buy (MESITA-5733); consumer-place-create-get and consumer-place-create-start: the flag does not gate the add, which always sells Add place and Add place with Premier (MESITA-6697)",
  },
  // Pricing plan step 2 (MESITA-6462): Premier as a yearly Stripe
  // subscription. Stays off until the webhook handlers (MESITA-6463) turn a
  // paid Checkout into an active row; turning it on stops the 365-day packs.
  premier_subscriptions: {
    about: "Premier: the doors sell a yearly Stripe subscription (one per place) instead of the one-time 365-day packs.",
    reader:
      "consumer-premier-refill-start and business-premier-start (_shared/premier/refill-checkout.ts startRefill → subscription-start.ts startPremierSubscription): on, a Checkout in mode subscription with the stored yearly Premier Price (tier 2, the retired Max, is refused tier_retired first), a pending_checkout reservation in premier_subscriptions first, no pack, renewal or partner code; off, the one-time 365-day packs (MESITA-6462); business-premier-get (_shared/premier/place-premier-read.ts): on, the read adds subscriptions: true and the place's live subscription, and Business › Premier shows it with the renewal toggle (business-premier-renewal) and Manage card and invoices instead of the packs (Upgrade to Max only while Max is sold, and it is not); consumer-premier-subscriptions-list: on, Me › Plan lists the Premier the guest pays, its toggle on consumer-premier-renewal; business-premier-portal-start (_shared/premier/subscription-manage.ts): off, 404 not_available (MESITA-6473); consumer-premier-renewal and business-premier-renewal (_shared/premier/renewal-control.ts): off, 404 not_available; on, renewal on/off by the payer before a claim and the owner after (the owner never turns a guest-paid renewal back on: 403 not_payer), and the owner's take-over Checkout from the period end (MESITA-6468); consumer-place-create-get and consumer-place-create-start (_shared/places/place-create-checkout.ts, place-create-payment.ts): the add always shows Add place and Add place with Premier (MESITA-6697); on, Premier at add is one Checkout in mode subscription (the one-time Standard line + the yearly line), the subscription becomes the new place's premier_subscriptions row once the place is created, and a partner code takes 20% off the first invoice as on every add (MESITA-6577); off, Premier at add is a one-time year in one Checkout in mode payment (MESITA-6466); business-place-create (Business › Add and claim): its tier step is never gated by this flag; it runs the consumer add's code, so the flag sets its Checkout mode the same way; cron-premier-renewal-reminders (_shared/premier/renewal-reminder.ts): on, seven days before an active year renews, one Me › Notifications row and push to the payer before a claim or the owner after; off, it reads nothing (MESITA-6471)",
  },
  // Spec M2: partner codes, commissions, the partners site, Me › Partners.
  genesis_partners: {
    about: "Partners: partner codes in the checkouts, commissions, the partners site and the Me › Partners box.",
    reader:
      "consumer-partner-code-create (_shared/partners/code.ts), consumer-partner-get, consumer-partner-purchases-list and consumer-partner-payouts-list (_shared/partners/reads.ts): off, each answers 404 not_available before any read (MESITA-5743); consumer-place-create-start, consumer-premier-refill-start and business-premier-start (_shared/partners/code.ts partnerCodeForStart): on, a sent partner_code is checked again and takes 20% off the payment; off, a sent code is refused with partner_codes_off and nothing opens, so Stripe never charges the list price behind a discounted button (MESITA-5752, MESITA-5894); consumer-partner-code-check and business-partner-code-check: off, 404 not_available; { probe: true } answers whether codes are on with no lookup (MESITA-5894); business-premier-get (_shared/premier/place-premier-read.ts): on, the read says partner_codes: true and each plan's price with a code, and Business › Premier shows the Partner code field (MESITA-5763); settleRefillPurchase, the place-creation payment's moves and cron-partner-transfers-sync (_shared/partners/commission.ts): on, a coded purchase records its partner's commission (PARTNER_COMMISSION_PERCENT of what was paid, _shared/partners/code.ts); off, nothing new is recorded, and what was earned stays owed and can be paid (MESITA-5768, MESITA-7132)",
  },
  // Off, a claim accepts the test code; on, it phones the place and the
  // test code stops working (MESITA-5688).
  claim_calls_live: {
    about: "Claims: a claim phones the place for real instead of accepting the test code.",
    reader:
      "business-place-code-call and business-place-code-check (_shared/business/place-call-code.ts callsLive): on, a random code, the Twilio call and the daily limits, and the test code is refused (MESITA-5688)",
  },
  // Spec L2 (MESITA-5825): the Business app's language setting. Off, the
  // console is English for everyone and Account has no Language row.
  business_language: {
    about: "Business app: the Language row on Account; the console follows the owner's choice, else the browser's language.",
    reader: "business-identity-get: the Business app's language and Account's Language row (MESITA-5825)",
  },
  // Genesis L2 point 19 (MESITA-5734): the guest app follows the guest's
  // language (saved choice, else the device's) and Settings has a Language
  // row. Off, the app stays in English and the row is hidden.
  guest_language: {
    about: "Guest app: the app reads in the guest's language (English, Spanish or Brazilian Portuguese) and Settings has a Language row.",
    reader:
      "consumer-profile-get: flags.guest_language, read by the web guest app's shell (MESITA-5734) and by mobile, whose app and Settings Language row follow it (MESITA-5827); the push sender (_shared/notifications/push.ts): on, each push reads in the guest's language, off, English (MESITA-5826)",
  },
  // Spec L1: Supabase Realtime, one private topic per signed-in guest and
  // one per place (the Business Console's Monitor).
  realtime: {
    about: "Every app: live updates over Supabase Realtime. Off, nothing is published.",
    reader:
      "publishToUser and publishToPlace (_shared/core/realtime.ts): publish to the guest's and the place's topic only when on (MESITA-5700, MESITA-5806); the place_activity trigger place_activity_announce_feed announces a new post on feed:all only when on (MESITA-5798); consumer-profile-get: flags.realtime, read by the web guest app's shell to open the guest's channel (MESITA-5731); business-identity-get: web-business opens the place's channel only when on; internal.realtime_flag_on() in the database: the balance and purchase triggers (MESITA-5803) and the consumer_notifications badge trigger (MESITA-5794) publish to the guest's topic only when on",
  },
  // Spec E5 point 16, L1 (MESITA-5740): each bill's public topic
  // bill:<channel_key>. On in production (MESITA-5824, migration
  // 20270126094100_bill_realtime_on): the screens do not poll fast, so this
  // switch is the kill switch. Off, the database sends nothing and no door
  // answers a topic: both Pay Bill screens run on their 5 s read alone and
  // the waiter's digits do not reach the guest as typed.
  bill_realtime: {
    about: "Pay Bill: the database tells each bill's topic when the bill changes, and the guest's and the waiter's reads answer that topic. Off, both screens wait up to 5 s for each change and the guest does not see the amount as it is typed.",
    reader:
      "consumer-pay-code-get and service-bill-get (_shared/bills/pay-bill.ts liveBillTopic): the bill's topic only when on; internal.pay_bills_announce in the database (internal.bill_realtime_on()): publishes only when on (MESITA-5740)",
  },
  // Spec C4 and G point 7: no Instagram account is verified in Genesis. The
  // DM proof stays built behind this switch for the day it comes back.
  instagram_verification: {
    about: "Guest app: verify an Instagram handle by sending Mesita one DM. Off, the handle stays unverified.",
    reader:
      "consumer-instagram-claim (channel, start_dm, dm_status) and webhook-instagram-message (receiveDms): off, no verify step and no DM proves anything (MESITA-5750)",
  },
  // MESITA-6542 (Bids 1): a guest bids for credits; places accept by hand.
  // Turning it on with real money is Pato's (needs-human).
  bids: {
    about: "Bids: a guest bids MX$200, MX$500 or MX$1,000 for credits to at least two places they pick; the bonus falls from 50% to 20%, 1 point every 2 minutes, reaching 20% as the bid ends at 1 hour; the first place to accept gets the money.",
    reader:
      "consumer-bid-send, consumer-bid-card, consumer-bids-list, business-bid-list and business-bid-accept (_shared/wallet/bid-guest.ts, bids.ts listPlaceBids, bid-accept.ts): off, each answers 404 not_available before any read or Stripe call; consumer-bid-cancel is never gated, so a guest can always take back a live bid (MESITA-6542); consumer-place-get (_shared/places/place-detail.ts placeTakesBids): the place read's `bids` is true only with the flag on and place_settings.bids on, and the place screen draws Bid Credits only then (MESITA-6568); cron-bid-pushes (_shared/wallet/bid-team-push.ts): off, it answers due 0 and sends the place's team no push, and the push-bids cron job makes no request (MESITA-6545)",
  },
  // MESITA-7239: every Credit Account brings US$10,000. A place asking for
  // more (or for another size) is parked: future/credit-requests.md.
  credit_requests: {
    about: "Business app: an owner asks Mesita for a credit line beside the US$10,000 the Credit Account brings.",
    reader:
      "business-credit-line-request: off, 409 requests_closed and nothing is stored; business-payments-get (_shared/business/payments-page.ts creditLineBlock): off, the catalog says can_request: false, blocked_by requests_closed, and Commerce shows no request button. A request already sent is still approved, accepted or withdrawn as before",
  },
  // MESITA-7129: Mesita sends money to a person's bank account (Stripe Global
  // Payouts). Turning it on is Pato's (needs-human): Stripe approves the
  // product first (MESITA-7126). docs/disputes-and-refunds/paying-people.md.
  global_payouts: {
    about: "Payouts to people: a guest adds a bank account on Stripe's form, and Mesita staff send them a Refund or a referral commission.",
    reader:
      "consumer-payout-account-start and consumer-payout-account-get (_shared/payouts/payee.ts): off, both answer 404 not_available before any read of payees or Stripe call; openPayout and cancelPayout (_shared/payouts/payout.ts): off, not_available, and no payout is opened or sent; payout_open in the database refuses again in its own transaction; webhook-stripe-payout-event (_shared/payouts/events.ts): off, a signed event answers 404 not_available, so Stripe delivers it again later (MESITA-7129)",
  },
  // MESITA-7124: the owner or staff end a place's Commerce account for good.
  // Turning it on is Pato's (needs-human): the lawyer's contract text comes
  // first (MESITA-7127). docs/credit-lines/commerce-accounts.md.
  commerce_terminate: {
    about: "Terminate a Commerce account: the owner in Business and staff in Admin end it, each guest's credit locks and the place owes it.",
    reader:
      "business-commerce-terminate and admin-commerce-terminate (_shared/business/commerce-terminate.ts): off, both answer 404 not_available before any read; commerce_account_terminate in the database refuses again in its own transaction; business-payments-get (_shared/business/payments-page.ts): on, commerce.can_terminate is true for the owner and Commerce shows Terminate; admin-credit-lines-list (_shared/admin/credit-lines-list.ts): on, can_terminate is true and All places shows Terminate. business-commerce-debt-start and admin-commerce-debt-transfer (_shared/business/commerce-debt.ts, MESITA-7128): off, both answer 404 not_available, no debt payment opens and no transfer is recorded, and the database refuses again. What an account that already ended shows, and the webhook and cron that finish a debt payment already taken, do not read the flag",
  },
} as const satisfies Record<string, FlagInfo>;

export type FlagName = keyof typeof FLAGS;

export const FLAG_NAMES = Object.keys(FLAGS).sort() as FlagName[];

export type FlagStates = Record<FlagName, boolean>;

/** The stored blob as every known flag's state: on only for the boolean true. */
export function flagsFrom(raw: unknown): FlagStates {
  const stored = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = {} as FlagStates;
  for (const name of FLAG_NAMES) out[name] = Object.hasOwn(stored, name) && stored[name] === true;
  return out;
}

function readStored(admin: SupabaseClient) {
  return admin
    .from("app_config")
    .select("feature_flags")
    .eq("id", 1)
    .maybeSingle();
}

/** Every known flag's state, read now. A failed read reads as all off. */
export async function readFlags(admin: SupabaseClient): Promise<FlagStates> {
  const { data, error } = await readStored(admin);
  if (error) console.error("[flags] read failed; every flag reads as off:", error.message);
  return flagsFrom(error ? null : data?.feature_flags);
}

/** Whether one flag is on, read now. An unknown name reads as off. */
export async function flagOn(admin: SupabaseClient, name: FlagName): Promise<boolean> {
  return (await readFlags(admin))[name] === true;
}
