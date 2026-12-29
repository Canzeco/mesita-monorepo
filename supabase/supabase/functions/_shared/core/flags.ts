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
  /** The server path that reads it, or null while nothing does yet.
   *  Admin › Settings › Etcetera › Features lists each flag and its state,
   *  read-only, and that page's FAQ carries its `about` (MESITA-7374,
   *  MESITA-7449); no screen shows `reader`. */
  reader: string | null;
};

/** Every flag that exists. A name that is not here is not a flag. */
export const FLAGS = {
  // Spec H and I: Premier quotes renewals and the owner buys from the
  // Business app. The add-a-place checkout sells the place only or + Premier
  // whatever this flag says (MESITA-6697).
  genesis_premier_plans: {
    about: "Premier plans: renewals and the owner's purchase in the Business app. The add-a-place checkout sells Add place with Premier whatever this flag says.",
    reader:
      "consumer-premier-refill-start and consumer-premier-refill-get (_shared/premier/refill-checkout.ts, refill-read.ts): on, the server names each purchase new, upgrade for the difference or renew, and a place holds one open purchase per tier (MESITA-5703); business-premier-start and business-premier-get (_shared/premier/refill-checkout.ts startOwnerRefill, place-premier-read.ts): on, the owner buys, upgrades or renews from the Business app, off the start answers 404 not_available and the read is the level, the Upgrade days, the ad counts and the read-only catalog, with nothing to buy (MESITA-5733); consumer-place-create-get and consumer-place-create-start: the flag does not gate the add, which always sells Add place and Add place with Premier (MESITA-6697)",
  },
  // Spec M2: partner codes, commissions, the partners site, Me › Partners.
  genesis_partners: {
    about: "Partners: partner codes in the checkouts, commissions, the partners site and the Me › Partners box.",
    reader:
      "consumer-partner-code-create (_shared/partners/code-create.ts), consumer-partner-get, consumer-partner-purchases-list and consumer-partner-payouts-list (_shared/partners/reads.ts): off, each answers 404 not_available before any read (MESITA-5743); consumer-place-create-start, consumer-premier-refill-start and business-premier-start (_shared/partners/code.ts partnerCodeForStart): on, a sent partner_code is checked again and takes 20% off the payment; off, a sent code is refused with partner_codes_off and nothing opens, so Stripe never charges the list price behind a discounted button (MESITA-5752, MESITA-5894); consumer-partner-code-check and business-partner-code-check: off, 404 not_available; { probe: true } answers whether codes are on with no lookup (MESITA-5894); business-premier-get (_shared/premier/place-premier-read.ts): on, the read says partner_codes: true and each plan's price with a code, and Business › Premier shows the Partner code field (MESITA-5763); settleRefillPurchase, the place-creation payment's moves and cron-partner-transfers-sync (_shared/partners/commission.ts): on, a coded purchase records its partner's commission (PARTNER_COMMISSION_PERCENT of what was paid, _shared/partners/code.ts); off, nothing new is recorded, and what was earned stays owed and can be paid (MESITA-5768, MESITA-7132)",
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
    about: "Guest app: the app reads in the guest's language (English or Spanish) and Settings has a Language row.",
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
    about: "Bids: a guest sends a Small Bid (MX$200, +30% bonus) or a Big Bid (MX$2,000, +40% bonus) to 2 to 20 places they pick; the bonus is fixed and the places have 10 minutes; the first place to accept gets the money.",
    reader:
      "consumer-bid-send, consumer-bid-card, consumer-bids-list, business-bid-list and business-bid-accept (_shared/wallet/bid-guest.ts, bids.ts listPlaceBids, bid-accept.ts): off, each answers 404 not_available before any read or Stripe call; consumer-bid-cancel is never gated, so a guest can always take back a live bid (MESITA-6542); consumer-place-get (_shared/places/place-detail.ts placeTakesBids): the place read's `bids` is true only with the flag on and place_settings.bids on, and the place screen draws Bid Credits only then (MESITA-6568); cron-bid-pushes (_shared/wallet/bid-team-push.ts): off, it answers due 0 and sends the place's team no push, and the push-bids cron job makes no request (MESITA-6545)",
  },
  // MESITA-7129: Mesita sends money to a person's bank account (Stripe Global
  // Payouts). Turning it on is Pato's (needs-human): Stripe approves the
  // product first (MESITA-7126). docs/disputes-and-refunds/paying-people.md.
  global_payouts: {
    about: "Payouts to people: a guest adds a bank account on Stripe's form, and Mesita staff send them a Refund or a referral commission.",
    reader:
      "consumer-payout-account-start and consumer-payout-account-get (_shared/payouts/payee.ts): off, both answer 404 not_available before any read of payees or Stripe call; openPayout and cancelPayout (_shared/payouts/payout.ts): off, not_available, and no payout is opened or sent; payout_open in the database refuses again in its own transaction; webhook-stripe-payout-event (_shared/payouts/events.ts): off, a signed event answers 404 not_available, so Stripe delivers it again later (MESITA-7129)",
  },
  // MESITA-7124: the owner or staff end a place's Merchant account for good.
  // Turning it on is Pato's (needs-human): the lawyer's contract text comes
  // first (MESITA-7127). docs/credit-lines/commerce-accounts.md.
  commerce_terminate: {
    about: "Terminate a Merchant account: the owner in Business and staff in Admin end it, each guest's credit locks and the place owes it.",
    reader:
      "business-commerce-terminate and admin-commerce-terminate (_shared/business/commerce-terminate.ts): off, both answer 404 not_available before any read; commerce_account_terminate in the database refuses again in its own transaction; business-payments-get (_shared/business/payments-page.ts): on, commerce.can_terminate is true for the owner and Commerce shows Terminate; admin-credit-lines-list (_shared/admin/credit-lines-list.ts): on, can_terminate is true and All places shows Terminate. business-commerce-debt-start and admin-commerce-debt-transfer (_shared/business/commerce-debt.ts, MESITA-7128): off, both answer 404 not_available, no debt payment opens and no transfer is recorded, and the database refuses again. What an account that already ended shows, and the webhook and cron that finish a debt payment already taken, do not read the flag",
  },
  // MESITA-8041: a place writes a short notification and sends it to the
  // guests who hold its Loyalty Card. Turning it on is Pato's: no guest gets
  // a place's own words before he says so. docs/notifications/place-notices.md.
  place_notices: {
    about: "A place sends a short notification to the guests who hold its Loyalty Card, and reads the list of what it sent.",
    reader:
      "business-notices-send and business-notices-list: off, each answers 404 not_available before the body is read, so nothing is checked, counted, written or pushed.",
  },
  // MESITA-7658: tell a place's owner when guests report it closed or not
  // taking their credit. Turning it on is Pato's: no real owner is messaged
  // before he says so. docs/closure/finding-out.md.
  place_signal_notice: {
    about: "Tell a place's owner once when guests' reports that it closed, or that it refuses their credit, reach the threshold.",
    reader:
      "place_signal_notice in the database, called after a guest's report is stored (_shared/reports/reports.ts): off, it answers off and writes no notice and no Me › Notifications row; on, the owner of a place with a Merchant account gets one place_reported row per signal in the window. The reports themselves and Admin › Approvals › Signals do not read the flag",
  },
  // MESITA-7583: the phone app sells Add a place (US$20) and a year of
  // Premier (US$200) through Apple's and Google's own sheet. Turning it on is
  // Pato's (needs-human, MESITA-7222): the store agreements, the two products,
  // the store server keys and the sandbox purchases come first.
  // docs/mobile-app/store-rules.md.
  store_purchases: {
    about: "Phone app: Add a place and Premier are bought through Apple's and Google's own payment sheet. Off, the phone sells them exactly as today.",
    reader:
      "consumer-store-purchase-verify, webhook-apple-store-event and webhook-google-play-event (_shared/store/store-purchase.ts): off, each answers 404 not_available before any read, receipt check or write, so a store notification is delivered again later; on, a receipt is checked with the store's keys (503 not_configured until Pato sets them) and recorded once in store_transactions",
  },
  // MESITA-7712, MESITA-7718: Special vouchers, the credit a place sells out
  // of a Mesita Capital purchase, and the Mesita Capital they sell under. Turning it
  // on is Pato's (needs-human): Stripe, the tax advisor and the lawyer clear
  // them first, and the terms special-2026-12 are a placeholder until then.
  // Listing and selling need this flag AND money_config.collect_special_share;
  // both move only by a migration. docs/vouchers/special.md,
  // docs/credit-lines/README.md.
  special_vouchers: {
    about: "Special vouchers and Mesita Capital: a place with a Mesita Capital purchase sells Special credit, and Mesita's share is taken at each sale. Off until Stripe, the tax advisor and the lawyer clear them; off, nothing Special is requested, listed or sold.",
    reader:
      "business-credit-line-request (_shared/business/credit-line-send.ts specialRequestOff): off, a request with kind special answers 404 not_available after the body parses and before any read or write of lines; a standard request never reads the flag. The credit-line admin doors (admin-credit-line-decide, admin-credit-line-grant, admin-credit-lines-list) do not read it: a staff grant is how a pilot starts (MESITA-7712). specialGate (_shared/wallet/special.ts), with money_config.collect_special_share: consumer-voucher-buy and consumer-express-pay-setup refuse a Special voucher with special_off unless both are on; consumer-vouchers-list, consumer-voucher-purchase-get, consumer-wallet-get and business-payments-get answer Special rows only to a client that sends special: true while both are on. Alone: admin-special-advances-list, admin-special-advance-record, admin-special-advance-status and admin-special-share-settle (_shared/admin/special-advances.ts) answer 409 special_off while the flag is off (MESITA-7718), and business-place-advances-list answers 404 not_available (MESITA-7762)",
  },
  // MESITA-8030: the one-place web app, rewards.mesita.ai/<place id>, shows
  // the guest's credits at that place and pays its bills. Turning it on is
  // Pato's. docs/rewards/pay-page.md.
  place_web_pay: {
    about: "One-place web app: a guest with a place's visits card sees their credits there and uses Pay Bill in the browser. It shows only at the places Mesita has switched on. Off, the page is the visits card alone.",
    reader:
      "consumer-pay-place-name-get (_shared/core/web-places.ts webPayOn): web_pay is true only with the flag on, the place listed in app_config.web_places (MESITA-8077) and Pay Bill on at the place (checkout_ok); apps/web-rewards shows the credits and the Pay Bill button, and makes a new QR, only then. The money doors do not read it, so a bill already open goes on to its end (MESITA-8030)",
  },
  // MESITA-8078: the one-place web app sells credits (Small, a typed card).
  // Turning it on is Pato's, after a pilot place is signed (MESITA-8076).
  // docs/vouchers/buy-on-the-web.md.
  place_web_buy: {
    about: "One-place web app: a guest buys a Small voucher in the browser with a card, at the places Mesita has switched on. Off, nothing is sold on the web.",
    reader:
      "consumer-voucher-buy (_shared/core/web-places.ts webBuyOn, _shared/wallet/voucher-buy.ts): a buy with channel web opens only with the flag on and the place listed in app_config.web_places, else 404 not_available before any row, limit slot or Stripe call; a purchase already open is answered to its end. A buy with no channel never reads it (MESITA-8078)",
  },
  // MESITA-8110: a visitor with no account buys a voucher on mesita.ai.
  // docs/vouchers/quick-checkout.md.
  quick_checkout: {
    about: "Quick Checkout: a visitor with no account buys a voucher on mesita.ai and takes it later through its link. Only at the places Mesita has switched on. Off, no new purchase starts; paid vouchers can still be taken.",
    reader:
      "consumer-voucher-quick-start (_shared/core/web-places.ts quickCheckoutOn, _shared/wallet/quick-start.ts): a purchase opens only with the flag on and the place listed in app_config.web_places, else 404 not_available before any row, limit slot or Stripe call; consumer-vouchers-list: quick_checkout says whether the page may offer it. The other Quick Checkout doors, the webhook and the settle cron never read it (MESITA-8110)",
  },
  // MESITA-8121, TEMPORARY: add a place on mesita.ai with no payment, to test.
  // docs/creation/paid-add.md. A later issue deletes it.
  free_test_add: {
    about: "Test: a second button in mesita.ai's Add a place box adds the place for free. Anyone on the page can use it, up to the day's limit. It ends by itself on 2027-01-12.",
    reader:
      "consumer-place-create-anonymous-start with free_test (_shared/places/free-test-add.ts freeTestOpen): off, 404 not_available before anything is counted or created; consumer-place-create-anonymous-get: free_test says whether the box shows the button (MESITA-8121)",
  },
  // MESITA-8062: Mesita Mini's own notifications. Off until Mini's push keys
  // are in place and it is in guests' hands. docs/notifications/notifications-and-push.md.
  mini_push: {
    about: "Mesita Mini: notifications about the guest's own places reach the Mini app too. Off, Mini shows them in Me › Notifications only.",
    reader:
      "miniMayHear (_shared/notifications/mini-push.ts), for every guest push: on, a guest's Mini installs get the notices about their own places, never one about a bid, a team or a guarantor; off, they get none. A token is stored either way (MESITA-8062)",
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
