// Feature flags (MESITA-5537; Genesis Rule 3, O1): there is only production,
// so unfinished work ships dark behind a flag.
//
// THE one reader of public.app_config.feature_flags. The stored blob is
// { "<flag>": true }; a flag is on only when its key holds the boolean true.
// A missing key, false, a non-boolean, a missing row and a failed read all
// read as off: a flag never turns a half-built feature on by accident.
//
// The server decides. A client never reads the column or guesses: the
// Business app gets the answers from business-identity-get, the admin console
// flips them through the `flags` section of admin-config-update
// (_shared/admin/config-section-flags.ts). Nothing is cached, so a saved flag
// reads on at the next request.
//
// Adding a flag: one entry in FLAGS, `reader: null` until a server path
// calls flagOn for it. Removing a flag: delete the entry and its flagOn calls
// in the named follow-up issue once the feature is on for good; the next
// console save drops the stored key.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type FlagInfo = {
  /** What turning it on shows, in the console's words. */
  about: string;
  /** The server path that reads it, or null while nothing does yet. The
   *  console shows Enforced with this text, or Not wired. */
  reader: string | null;
};

/** Every flag that exists. A name that is not here is not a flag. */
export const FLAGS = {
  // Spec A1: the Business app's Onboard page (Connect Stripe, Credit
  // Account, first credit line).
  genesis_onboard: {
    about: "Business app: the Onboard page.",
    reader: "business-identity-get: the Business app's Onboard row and page (MESITA-5597)",
  },
  // Spec A1 step 2, open question 15: the credits agreement's document.
  credit_account_document: {
    about: "Business app: the credits agreement document in Onboard step 2.",
    reader: null,
  },
  // Spec C1 (MESITA-5746): who can buy a Welcome voucher.
  welcome_rules: {
    about: "Guest app: Welcome needs a verified phone, an Instagram handle, a profile photo and a first purchase at the place.",
    reader: "consumer-voucher-buy, consumer-vouchers-list and every guest offer read (_shared/wallet/vouchers.ts readWelcomeRules)",
  },
  // Spec H and I: add-a-place sells the place only, + Pro or + Max; Premier
  // quotes upgrades and renewals; the owner buys from the Business app.
  genesis_premier_plans: {
    about: "Premier plans: the add-a-place bundles, upgrades and renewals, and the owner's purchase in the Business app.",
    reader:
      "consumer-premier-refill-start and consumer-premier-refill-get (_shared/premier/refill-checkout.ts, refill-read.ts): on, the server names each purchase new, upgrade for the difference or renew, and a place holds one open purchase per tier (MESITA-5703); business-premier-start and business-premier-get (_shared/premier/refill-checkout.ts startOwnerRefill, place-premier-read.ts): on, the owner buys, upgrades or renews from the Business app, off the start answers 404 not_available and the read is the one from before (MESITA-5733); consumer-place-create-get and consumer-place-create-start (_shared/places/place-create-checkout.ts): on, the add-a-place checkout sells the place only, + a year of Pro or + a year of Max in one payment (MESITA-5712)",
  },
  // Spec M2: partner codes, commissions, the partners site, Me › Partners.
  genesis_partners: {
    about: "Partners: partner codes in the checkouts, commissions, the partners site and the Me › Partners box.",
    reader:
      "consumer-partner-onboarding-start and consumer-partner-get (_shared/partners/connect.ts): off, both answer 404 not_available and make no Stripe call (MESITA-5722); consumer-partner-code-create (_shared/partners/code.ts), consumer-partner-purchases-list and consumer-partner-payouts-list (_shared/partners/reads.ts): off, each answers 404 not_available before any read (MESITA-5743); consumer-place-create-start, consumer-premier-refill-start and business-premier-start (_shared/partners/code.ts partnerCodeForStart): on, a sent partner_code is checked again and takes 10% off the payment; off, a sent code is refused with partner_codes_off and nothing opens, so Stripe never charges the list price behind a discounted button (MESITA-5752, MESITA-5894); consumer-partner-code-check and business-partner-code-check: off, 404 not_available; { probe: true } answers whether codes are on with no lookup (MESITA-5894); business-premier-get (_shared/premier/place-premier-read.ts): on, the read says partner_codes: true and each plan's price with a code, and Business › Premier shows the Partner code field (MESITA-5763); settleRefillPurchase, the place-creation payment's moves and cron-partner-transfers-sync (_shared/partners/commission.ts): on, a coded purchase records its partner's 30% and transfers it to the partner's Stripe account; off, nothing is recorded and no transfer is made, even for a row that carries a code (MESITA-5768)",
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
      "consumer-profile-get: flags.guest_language, read by the web guest app's shell (MESITA-5734) and by mobile-consumer, whose app and Settings Language row follow it (MESITA-5827); the push sender (_shared/notifications/push.ts): on, each push reads in the guest's language, off, English (MESITA-5826)",
  },
  // Spec L1: Supabase Realtime, one private topic per signed-in guest and
  // one per place (the Business Console's Monitor).
  realtime: {
    about: "Every app: live updates over Supabase Realtime. Off, nothing is published.",
    reader:
      "publishToUser and publishToPlace (_shared/core/realtime.ts): publish to the guest's and the place's topic only when on (MESITA-5700, MESITA-5806); the place_activity trigger place_activity_announce_feed announces a new post on feed:all only when on (MESITA-5798); consumer-profile-get: flags.realtime, read by the web guest app's shell to open the guest's channel (MESITA-5731); business-identity-get: web-business opens the place's channel only when on; internal.realtime_flag_on() in the database: the balance and purchase triggers (MESITA-5803) and the consumer_notifications badge trigger (MESITA-5794) publish to the guest's topic only when on",
  },
  // Spec E5 point 16, L1 (MESITA-5740): each bill's public topic
  // bill:<channel_key>. On in production since MESITA-5824 (its migration
  // 20270126094100_bill_realtime_on): the screens no longer poll fast, so
  // this switch is the kill switch. Off, the database sends nothing and no
  // door answers a topic: both Pay Bill screens run on their 5 s read alone
  // and the waiter's digits no longer reach the guest as typed.
  bill_realtime: {
    about: "Pay Bill: the database tells each bill's topic when the bill changes, and the guest's and the waiter's reads answer that topic. Off, both screens wait up to 5 s for each change and the guest no longer sees the amount as it is typed.",
    reader:
      "consumer-pay-code-get and service-bill-get (_shared/bills/pay-bill.ts liveBillTopic): the bill's topic only when on; internal.pay_bills_announce in the database (internal.bill_realtime_on()): publishes only when on (MESITA-5740)",
  },
  // Spec E1 point 3, E2 step 2 (MESITA-5773): the waiter types their code
  // during the checkout. Off, no code is asked and the four service doors
  // answer as before. Switched on by the table's close-out issue (MESITA-5831)
  // once every place with Pay Bill on holds a code.
  waiter_codes: {
    about: "Pay Bill: the waiter types their waiter code on each bill before it is sent; too many wrong codes end the checkout.",
    reader:
      "service-bill-code (_shared/bills/pay-bill.ts billCodeDoor): off, 404 not_available, after the scan token; service-bill-get (readBillCode): code_step off | needed | done | no_codes and the waiter's name; service-bill-send (billCodeRefusal): on, a bill with no code is refused code_needed; the flag unread, refused 503 code_unchecked (MESITA-5773, MESITA-5933); pay_bill_send in the database (internal.waiter_codes_on()): on, a bill with no code of its own place is refused code_needed under the bill's lock, and a failed flag read aborts the send (MESITA-5949)",
  },
  // MESITA-5960 (split from MESITA-5073): one Story Reward, built dark. On,
  // the owner sets Off · MX$20 · MX$50 · MX$100 on Business › Offers, the
  // waiter's Receipt shows "Posted a Story", and the guest's Offers page shows
  // the Post row. Turning it on is Pato's (launch timing, Meta's and Mexico's
  // rules on rewarded Stories).
  story_reward: {
    about: "Story Reward: the owner's setting on Offers, the waiter's \"Posted a Story\" tick on the Receipt (a fixed credit 3 hours after the bill closes, one per guest per place per day) and the guest's Post row.",
    reader:
      "business-payments-get and business-payment-set key post_reward, service-bill-get (bill.story) and service-bill-story, consumer-vouchers-list and consumer-place-get (money.post_reward) (_shared/bills/story-reward.ts); pay_bill_story_reward in the database (internal.story_reward_on()): off, the tick is refused not_available (MESITA-5960)",
  },
  // Spec C4 and G point 7: no Instagram account is verified in Genesis. The
  // DM proof stays built behind this switch for the day it comes back.
  instagram_verification: {
    about: "Guest app: verify an Instagram handle by sending Mesita one DM. Off, the handle stays unverified.",
    reader:
      "consumer-instagram-claim (channel, start_dm, dm_status) and webhook-instagram-message (receiveDms): off, no verify step and no DM proves anything (MESITA-5750)",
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

/** Whether one flag is on, read now, for a gate that must fail closed
 *  (MESITA-5933): a failed read throws instead of reading as off, so a flag
 *  that guards money (waiter_codes on service-bill-send) is never skipped
 *  because app_config could not be read. A missing row still reads as off. */
export async function flagOnOrThrow(admin: SupabaseClient, name: FlagName): Promise<boolean> {
  const { data, error } = await readStored(admin);
  if (error) throw new Error(`app_config: ${error.message}`);
  return flagsFrom(data?.feature_flags)[name] === true;
}
