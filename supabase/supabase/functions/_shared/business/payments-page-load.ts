// Business › Payments' reads (business-payments-get): everything the page
// needs about one place's money, in two waves. What the page makes of it is
// payments-page.ts and payments-page-views.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
import type { Timer } from "../core/timing.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";
import { readPlaceRefunds } from "../refunds/place-refunds.ts";
import { CASHBACK_DEFAULTS, readCashbackRates, readVoucherPrices } from "../wallet/cashback.ts";
import { readMoneyConfig } from "../wallet/money-config.ts";
import { specialShown } from "../wallet/special.ts";
import { readPlaceOutstanding } from "../wallet/voucher-limit.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { readCameBack } from "./came-back.ts";
import { readCardColor } from "./card-color.ts";
import { commerceEnded } from "./commerce-accounts.ts";
import { readDebt } from "./commerce-debt.ts";
import { readCommerceState, terminateOn } from "./commerce-terminate.ts";
import { readCatalog } from "./credit-lines-catalog.ts";
import { readLineUse, readPlaceLines } from "./credit-lines-views.ts";
import { readGuarantorState } from "./guarantor.ts";
import { readOnboardingState } from "./onboarding-state.ts";
import { type LedgerView, readLedger } from "./payments-ledger.ts";
import { syncPendingAccount } from "./payments-other-accounts.ts";
import { readSettings } from "./payments-settings.ts";
import { readContract, readCurrentTerms } from "./payments-terms.ts";
import { accountForRead } from "./payments.ts";
import { ownsPlace } from "./place-access.ts";

/** The place's Partner account (MESITA-7124): null until there is something
 *  to show, the flag on at an open account or an account that ended.
 *  `can_terminate` is the owner's alone: Mesita staff end it in Admin.
 *  MESITA-7128: once ended, `debt` is how it is paid and how that payment
 *  stands, read before the account since it may settle it; `can_pay` is the
 *  owner's, while a card payment can open. MESITA-8053: `refunds` is each
 *  guest's refund, `{ rows, more }`, the owner's alone; null for anyone else,
 *  at an open account, or when its read failed. */
async function readCommerce(admin: SupabaseClient, placeId: string, userId: string) {
  const [on, ended] = await Promise.all([terminateOn(admin), commerceEnded(admin, placeId)]);
  if (!on && !ended) return null;
  const [first, owner] = await Promise.all([readCommerceState(admin, placeId), ownsPlace(admin, userId, placeId)]);
  if ("code" in first) return null;
  const debt = first.status === "open" ? null : await readDebt(admin, first);
  const state = debt?.payment ? await readCommerceState(admin, placeId) : first;
  if ("code" in state) return null;
  // MESITA-8053: each guest's refund, for the owner of an ended account. A
  // side read: when it fails the page still says what the place owes.
  const refunds = owner && state.status !== "open"
    ? await readPlaceRefunds(admin, state.commerce_account_id, paymentsLivemode()).catch((e) => {
      console.error(`[payments] refunds place=${placeId} error=${errorMessage(e)}`);
      return null;
    })
    : null;
  return { ...state, terminated_note: null, can_terminate: on && owner && state.can_end, debt, can_pay: on && owner && debt?.quote != null, refunds };
}

/** Every read of the page. `special`: the client sent `special: true`
 *  (MESITA-7718). */
export async function loadPaymentsPage(
  ctx: { admin: SupabaseClient; userId: string; timer: Timer },
  input: { placeId: string; special: boolean },
) {
  const { admin, userId, timer } = ctx;
  const { placeId } = input;

  // Two waves (MESITA-5466), so ~14 reads of ~35 ms plus the Stripe GET
  // never run one after another: everything that needs only the place id
  // starts at once, and the two reads that need the place's currency start
  // as soon as the place row answers. Failures: a read with no catch still rejects into Promise.all
  // (the 500), a read that had a fallback keeps it. Promise.all attaches a
  // handler to every input, so nothing is left unhandled on an early 500.
  // Supabase drops the isolate after the response, so a Stripe snapshot write
  // still running then is lost; harmless, the next read writes it again.
  const livemode = paymentsLivemode();
  const key = paymentsStripeKey();
  const stripe = key ? stripeClient(key) : null;
  const readCurrent = () =>
    accountForRead(admin, placeId, stripe, livemode, (err) => {
      // Stripe unreachable, or the account gone from this universe: answer
      // what the row last said rather than nothing.
      console.error(`[business-payments-get] refresh: ${errorMessage(err)}`);
    });
  // MESITA-7108: another account being set up. Once Stripe lets it charge it
  // becomes the current one here (the webhook does the same), so the current
  // one is read after. With none being set up this is one indexed read.
  const pendingP = syncPendingAccount(admin, stripe, placeId, livemode);
  const accountP = pendingP.then(readCurrent).then((a) => {
    timer.mark("stripe");
    return a;
  });
  // MESITA-3913: the one currency of this place's Loyalty Cards.
  const placeP = readVoucherPlace(admin, placeId);
  // MESITA-7561: the owner still picks it in the terms while nothing locks it
  // (place_currency_open). A failed read counts as locked: no picker.
  const currencyOpenP = Promise.resolve(admin.rpc("place_currency_open", { p_place_id: placeId })).then(
    (r) => !r.error && r.data === true,
    () => false,
  );
  // MESITA-8097: the colour of the place's card. A failed read is null: the
  // page shows the rest and no picker.
  const cardColorP = readCardColor(admin, placeId).catch((err) => {
    console.error(`[business-payments-get] card_color: ${errorMessage(err)}`);
    return null;
  });
  // Wave B: the reads keyed on the currency.
  const waveBP = placeP.then(async (placeRes) => {
    if (!placeRes.ok) return null;
    const currency = String(placeRes.place?.currency ?? "MXN").toUpperCase();
    const [outstanding, catalogBase] = await Promise.all([
      readPlaceOutstanding(admin, placeId, currency.toLowerCase(), livemode).catch((err) => {
        console.error(`[business-payments-get] wallet_place_outstanding: ${errorMessage(err)}`);
        return null;
      }),
      readCatalog(admin, currency).catch((err) => {
        console.error(`[business-payments-get] credit_line_catalog: ${errorMessage(err)}`);
        return null;
      }),
    ]);
    timer.mark("waveB");
    return { outstanding, catalogBase };
  });
  // MESITA-5633: the page's Stripe and Partner account steps come from the one
  // onboarding reader, over the account and the agreement read here (no second
  // query), so blocked_by and the two doors' refusals are one rule.
  // MESITA-5709: the text shown and the version the signature is read
  // against are one stored row, read once.
  const termsP = readCurrentTerms(admin);
  const contractP = readContract(admin, placeId, termsP);
  const onboardingP = readOnboardingState(admin, placeId, {
    steps: ["stripe_ready", "credit_account_signed"],
    account: accountP,
    contract: contractP,
  });
  // MESITA-5975: the place's own clock, which cash due prints in and the
  // ledger's day, week and month start in.
  // Promise.resolve: a query builder runs again on every then, so it is read once.
  const profileP = Promise.resolve(readPlaces(admin, `instagram_url, google_place_id, ${PLACE_ZONE_COLUMNS}`, { raw: true }).eq("id", placeId).maybeSingle());
  // MESITA-6649: the fee breakdown (payments-ledger.ts), keyed on the
  // currency and the zone, so it starts as soon as both answer. A failed
  // read is null: the page shows the rest.
  const ledgerP: Promise<LedgerView | null> = Promise.all([placeP, profileP]).then(async ([placeRes, profile]) => {
    if (!placeRes.ok) return null;
    const view = await readLedger(admin, {
      placeId,
      currency: String(placeRes.place?.currency ?? "MXN"),
      zone: placeZone(profile.data as { timezone?: unknown; lng?: unknown } | null),
      livemode,
      stripe: key ? stripeClient(key) : null,
      // MESITA-7718: Special sales only for a client that asks, gate on.
      special: () => specialShown(admin, input.special),
    });
    timer.mark("ledger");
    return view;
  }).catch((err) => {
    console.error(`[business-payments-get] ledger: ${errorMessage(err)}`);
    return null;
  });
  const [
    account,
    settings,
    contract,
    onboarding,
    placeRes,
    summaryRes,
    dueRes,
    cashback,
    limitRes,
    profileRes,
    cameBack,
    config,
    lineRows,
    waveB,
    prices,
    ledger,
    commerce,
    guarantor,
    pending,
    terms,
    currencyOpen,
    cardColor,
  ] = await Promise.all([
    accountP,
    readSettings(admin, placeId),
    contractP,
    onboardingP,
    placeP,
    // CREDITS BALANCE (MESITA-3946, Pato: "Credits Balance"): the credit guests
    // hold here now, Available + Pending, the sum Operations › Money shows. A
    // failed read is null.
    admin.rpc("place_credits_balance", { p_place_id: placeId, p_livemode: livemode }),
    // MESITA-5452: an accepted bill waiting for its waiter, cash or a bill
    // the credits cover whole (MESITA-4889).
    admin.from("pay_bills")
      .select("id, cash_cents, credit_cents, guest_label, held_at")
      .eq("place_id", placeId)
      .eq("status", "accepted")
      .in("tender", ["cash", "credits"])
      .not("held_at", "is", null)
      .order("held_at", { ascending: true }),
    // MESITA-4698: a failed read shows the defaults rather than no page.
    readCashbackRates(admin, placeId).catch((err) => {
      console.error(`[business-payments-get] cashback: ${errorMessage(err)}`);
      return { ...CASHBACK_DEFAULTS };
    }),
    // MESITA-4732: the Credit Limit box and the read-only Place Username.
    // MESITA-5975: with the place's own clock, the one cash due prints in.
    admin.rpc("place_credit_limit_info", { p_place_id: placeId, p_livemode: livemode }),
    profileP,
    // MESITA-5069: guests who came back to spend cashback; null when the read fails.
    readCameBack(admin, placeId, livemode).catch((err) => {
      console.error(`[business-payments-get] came_back: ${errorMessage(err)}`);
      return null;
    }),
    readMoneyConfig(admin),
    // MESITA-5409: the credit lines and the request box. MESITA-5590: with
    // what each line holds, read from the ledger's links.
    // MESITA-7712: the page's lines are the standard ones (the balance
    // limit). The special ones are read beside them only to know whether one
    // waits for Stripe (payments-page.ts's safety net); the page does not list them.
    Promise.all([readPlaceLines(admin, placeId, livemode), readLineUse(admin, placeId, livemode), readPlaceLines(admin, placeId, livemode, "special")]).catch((err) => {
      console.error(`[business-payments-get] place_credit_lines: ${errorMessage(err)}`);
      return null;
    }),
    waveBP,
    // MESITA-5551: the stored voucher prices. A failed read shows the
    // code's prices rather than no page (display only: the guest's buy is
    // priced by its own read).
    readVoucherPrices(admin).catch((err) => {
      console.error(`[business-payments-get] voucher_prices: ${errorMessage(err)}`);
      return null;
    }),
    ledgerP,
    // MESITA-7124: a failed read leaves the card out rather than no page.
    readCommerce(admin, placeId, userId).catch((err) => {
      console.error(`[business-payments-get] commerce: ${errorMessage(err)}`);
      return null;
    }),
    // MESITA-7125: null when the read failed; the page then asks for nothing.
    readGuarantorState(admin, placeId).catch((err) => {
      console.error(`[business-payments-get] guarantor: ${errorMessage(err)}`);
      return null;
    }),
    pendingP,
    termsP,
    currencyOpenP,
    cardColorP,
  ]);
  timer.mark("waveA");
  return {
    livemode,
    account,
    settings,
    contract,
    onboarding,
    placeRes,
    summaryRes,
    dueRes,
    cashback,
    limitRes,
    profileRes,
    cameBack,
    config,
    lineRows,
    waveB,
    prices,
    ledger,
    commerce,
    guarantor,
    pending,
    terms,
    currencyOpen,
    cardColor,
  };
}
