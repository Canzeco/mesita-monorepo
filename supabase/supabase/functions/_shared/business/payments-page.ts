// business-payments-get' page read (MESITA-5448): Business › Payments,
// every read of the place's money in two waves, and the reply.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import type { Timer } from "../core/timing.ts";
import { accountForRead, accountView } from "./payments.ts";
import { syncPendingAccount } from "./payments-other-accounts.ts";
import { readSettings } from "./payments-settings.ts";
import { googleOfferView, readGoogleOpens } from "./google-offer.ts";
import { readContract, readCurrentTerms } from "./payments-terms.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { errorMessage } from "../core/errors.ts";
import { readPlaceRefunds } from "../refunds/place-refunds.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { CASHBACK_DEFAULTS, readCashbackRates, readVoucherPrices } from "../wallet/cashback.ts";
import { catalogLines, type VoucherCatalogLine, vouchersOnSale, vouchersLeft } from "../wallet/vouchers.ts";
import { readPlaceOutstanding } from "../wallet/voucher-limit.ts";
import { placeFeeBps, saleSplit } from "../wallet/fee.ts";
import { MESITA_FEE_BPS_BID, MESITA_FEE_BPS_VOUCHER } from "../wallet/money.ts";
import { voucherBonusFrom } from "../wallet/cashback.ts";
import { moneyState } from "../wallet/money-state.ts";
import { readMoneyConfig } from "../wallet/money-config.ts";
import { specialShown } from "../wallet/special.ts";
import { readSpecialBlock } from "./payments-special.ts";
import { readCameBack } from "./came-back.ts";
import { type CreditLineView, lineState, lineViews, readLineUse, readPlaceLines } from "./credit-lines-views.ts";
import { markCatalogOptions, readCatalog } from "./credit-lines-catalog.ts";
import { readPlaces } from "../places/place-read.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
import { commerceEnded } from "./commerce-accounts.ts";
import { readDebt } from "./commerce-debt.ts";
import { readCommerceState, terminateOn } from "./commerce-terminate.ts";
import { ownsPlace } from "./place-access.ts";
import { readCardColor } from "./card-color.ts";
import { readOnboardingState } from "./onboarding-state.ts";
import { putApprovedLimitLive } from "./credit-line-go-live.ts";
import { readGuarantorState } from "./guarantor.ts";
import { type LedgerView, readLedger } from "./payments-ledger.ts";

type CreditLimitStep = { step: "credits" | "stripe"; limit_cents: number };
type CreditLimitView = {
  limit_cents: number | null;
  outstanding_cents: number;
  currency: string;
  tier: "credit_lines";
  next: CreditLimitStep | null;
  fee_bps: number | null;
  fee_line_id: string | null;
};

const CREDIT_LIMIT_TIERS = new Set(["credit_lines"]);

/** MESITA-4732: place_credit_limit_info's jsonb as the Offers page reads it;
 *  null when the place has none (no such place). */
function creditLimitView(info: unknown, outstandingCents: number, currency: string): CreditLimitView | null {
  if (!info || typeof info !== "object") return null;
  const row = info as { limit_cents?: unknown; currency?: unknown; tier?: unknown; next?: unknown; fee_bps?: unknown; fee_line_id?: unknown };
  const tier = String(row.tier ?? "");
  if (!CREDIT_LIMIT_TIERS.has(tier)) return null;
  const next = row.next && typeof row.next === "object" ? row.next as { step?: unknown; limit_cents?: unknown } : null;
  return {
    limit_cents: row.limit_cents === null || row.limit_cents === undefined ? null : Number(row.limit_cents),
    outstanding_cents: outstandingCents,
    currency: typeof row.currency === "string" && row.currency ? row.currency.toUpperCase() : currency,
    tier: tier as CreditLimitView["tier"],
    next: next && (next.step === "credits" || next.step === "stripe")
      ? { step: next.step, limit_cents: Number(next.limit_cents ?? 0) }
      : null,
    // MESITA-6645: the voucher fee is fee.ts's placeFeeBps (5% for every
    // place, MESITA-6725), never the rate a signed line recorded; null only
    // when the read had no fee at all.
    fee_bps: row.fee_bps === null || row.fee_bps === undefined ? null : placeFeeBps(),
    fee_line_id: typeof row.fee_line_id === "string" ? row.fee_line_id : null,
  };
}

/** Why this place cannot send a balance limit request now, or null when it
 *  can: the first missing step, in requestCreditLine's own guard order (owner,
 *  the Merchant account, currency, one request at a time, the rate), so the
 *  page names the step the server would refuse on. Stripe is not one
 *  (MESITA-7407). `supported` is null when the sizes could not be read. */
export function creditLineBlock(i: {
  canEdit: boolean;
  contractSigned: boolean;
  supported: boolean | null;
  pending: boolean;
  /** An approved limit waits for Stripe. */
  approvedWaiting: boolean;
  fxError: string | null;
}): string | null {
  if (!i.canEdit) return "not_owner";
  if (!i.contractSigned) return "needs_contract";
  if (i.supported === false) return "currency_unsupported";
  if (i.pending) return "pending_exists";
  if (i.approvedWaiting) return "approved_waiting";
  return i.fxError;
}

/** MESITA-5695: the catalog lines with how one sale divides: `fee_cents`
 *  (Mesita's) and `place_cents` (the place's), adding up to `price_cents`.
 *  Both null when the place's fee is unknown. Pure. */
export function voucherSplits<K extends string>(
  lines: Record<K, VoucherCatalogLine>,
  feeBps: number | null,
): Record<K, VoucherCatalogLine & { fee_cents: number | null; place_cents: number | null }> {
  const out = {} as Record<K, VoucherCatalogLine & { fee_cents: number | null; place_cents: number | null }>;
  for (const k of Object.keys(lines) as K[]) {
    const split = feeBps === null ? { fee_cents: null, place_cents: null } : saleSplit(lines[k].price_cents, feeBps);
    out[k] = { ...lines[k], ...split };
  }
  return out;
}

/** MESITA-5409: "Signing as <owner name>": the Google profile's name. */
export function signerName(meta: unknown): string | null {
  const m = (meta ?? {}) as { full_name?: unknown; name?: unknown };
  const n = typeof m.full_name === "string" ? m.full_name : typeof m.name === "string" ? m.name : "";
  return n.trim() || null;
}

/** The place's Merchant account (MESITA-7124): null until there is something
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

/** The Payments page for one place the caller may read. `canEdit` is
 *  canManage(access.role), decided by the door. */
export async function readPaymentsPage(
  ctx: { admin: SupabaseClient; user: AuthedUser; timer: Timer },
  input: {
    placeId: string;
    canEdit: boolean;
    /** The second read, after an approved limit went live here. */
    opened?: boolean;
    /** MESITA-7718: the client sent `special: true`. */
    special?: boolean;
  },
): Promise<Response> {
  const { admin, user, timer } = ctx;
  const { placeId, canEdit } = input;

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
  // MESITA-5633: the page's Stripe and Merchant account steps come from the one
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
      special: () => specialShown(admin, input.special === true),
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
    came_back,
    config,
    lineRows,
    waveB,
    prices,
    ledger,
    commerce,
    guarantor,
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
    // waits for Stripe (the safety net below); the page does not list them.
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
    readCommerce(admin, placeId, user.id).catch((err) => {
      console.error(`[business-payments-get] commerce: ${errorMessage(err)}`);
      return null;
    }),
    // MESITA-7125: null when the read failed; the page then asks for nothing.
    readGuarantorState(admin, placeId).catch((err) => {
      console.error(`[business-payments-get] guarantor: ${errorMessage(err)}`);
      return null;
    }),
  ]);
  timer.mark("waveA");
  // MESITA-7407: Mesita approved the limit before Stripe was ready, and Stripe
  // is ready now: it goes live here, once, and the page is read again with it.
  // account.updated does the same; this is its safety net. A failure leaves
  // the page as it is; the next read tries again.
  const waits = !input.opened && onboarding.stripe_ready === true && onboarding.credit_account_signed === true &&
    lineRows !== null && [...lineRows[0], ...lineRows[2]].some((l) => lineState(l) === "approved");
  if (waits) {
    const live = await putApprovedLimitLive(admin, placeId).catch((err) => {
      console.error(`[business-payments-get] balance limit: ${errorMessage(err)}`);
      return false;
    });
    if (live) return await readPaymentsPage(ctx, { ...input, opened: true });
  }
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const placeRow = placeRes.place;
  const { data: summary, error: sumErr } = summaryRes;
  if (sumErr) console.error(`[business-payments-get] place_credits_balance: ${sumErr.message}`);
  const sum = (summary ?? null) as { available_cents?: unknown; pending_cents?: unknown } | null;
  const credits_balance = sumErr || !sum
    ? null
    : { available_cents: Number(sum.available_cents ?? 0), pending_cents: Number(sum.pending_cents ?? 0) };
  const dueRows = dueRes.data;
  const currency = String(placeRow?.currency ?? "MXN").toUpperCase();
  const outstanding = waveB?.outstanding ?? null;
  const catalogBase = waveB?.catalogBase ?? null;
  if (limitRes.error) console.error(`[business-payments-get] place_credit_limit_info: ${limitRes.error.message}`);
  if (profileRes.error) console.error(`[business-payments-get] places: ${profileRes.error.message}`);
  const credit_limit = limitRes.error || outstanding === null ? null : creditLimitView(limitRes.data, outstanding, currency);
  // MESITA-5134: the read-only package table and the one Prepay flag, by the
  // guest's own rule (moneyState, the pause and the Credits Limit).
  const lines = catalogLines(currency.toLowerCase(), voucherBonusFrom(cashback, prices));
  // MESITA-5695: how one sale of each voucher divides, for the Offers
  // page's "?" panel: the place's own fee (the buy's reading of it,
  // placeFeeBps) on the catalog's price, by fee.ts's one split. A failed
  // limit read leaves the fee unknown and the panel shows no split.
  // The owner is shown the place's share and Mesita's fee only; Stripe's
  // processing fee and Mesita's net are Admin's (MESITA-5603). Today's
  // Connect accounts are created with controllerFees(false) (payments-connect.ts),
  // payer "account": the place pays Stripe's card fee, which this split does
  // not show; the page's words say it (offers.explain*).
  const fee_bps = limitRes.error || !limitRes.data ? null : placeFeeBps();
  const catalog = voucherSplits(lines, fee_bps);
  // Never null here: the two reads these derive from answered above.
  const charging = onboarding.stripe_ready === true;
  const state = moneyState(settings, { charges_enabled: charging }, null);
  const sale = vouchersOnSale(
    state,
    config.buying_paused,
    credit_limit ? { outstandingCents: credit_limit.outstanding_cents, limitCents: credit_limit.limit_cents } : null,
    catalog,
  );
  // MESITA-5300: the place's own room, exactly: what is left under its
  // Credits Limit and how many of each voucher fit (the guest sees words).
  const room = credit_limit ? { outstandingCents: credit_limit.outstanding_cents, limitCents: credit_limit.limit_cents } : null;
  const left = vouchersLeft(room, catalog);
  const stock = left && credit_limit?.limit_cents != null
    ? { room_cents: Math.max(credit_limit.limit_cents - credit_limit.outstanding_cents, 0), left }
    : null;
  const credit_lines: CreditLineView[] | null = lineRows ? lineViews(lineRows[0], currency, lineRows[1]) : null;
  const blocked_by = creditLineBlock({
    canEdit,
    contractSigned: onboarding.credit_account_signed === true,
    supported: catalogBase ? catalogBase.supported : null,
    pending: credit_lines?.some((l) => l.state === "pending") ?? false,
    approvedWaiting: credit_lines?.some((l) => l.state === "approved") ?? false,
    fxError: catalogBase ? catalogBase.fx_error?.code ?? null : "fx_unavailable",
  });
  // Each size open or closed by the request door's own rule, over the rows of
  // this livemode read above.
  const credit_line_catalog = catalogBase
    ? {
      ...catalogBase,
      options: markCatalogOptions(catalogBase.options, lineRows ? lineRows[0] : null, catalogBase.fx?.rate ?? null),
      can_request: blocked_by === null,
      blocked_by,
      signer: { name: signerName(user.raw?.user_metadata), email: user.email },
    }
    : null;
  const igRaw = (profileRes.data as { instagram_url?: unknown } | null)?.instagram_url;
  const instagram_url = typeof igRaw === "string" && igRaw.trim() ? igRaw.trim() : null;
  // A failed read still answers a zone: the longitude guess's last resort.
  const timezone = placeZone(profileRes.data as { timezone?: unknown; lng?: unknown } | null);
  // MESITA-7684: Commerce › Google's words, from the vouchers switched On,
  // and the opens its tagged link brought.
  const offerOf = (k: "voucher_200" | "voucher_1000" | "voucher_5000") => settings[k] === true ? { price_cents: catalog[k].price_cents, credit_cents: catalog[k].credit_cents } : null;
  const google = googleOfferView({
    placeId,
    googlePlaceId: (profileRes.data as { google_place_id?: unknown } | null)?.google_place_id,
    currency,
    small: offerOf("voucher_200"),
    medium: offerOf("voucher_1000"),
    big: offerOf("voucher_5000"),
    opens: await readGoogleOpens(admin, placeId),
  });
  // MESITA-7726: Mesita Capital and the Special vouchers, one block beside
  // the page's own keys, only for a client that asks while the gate is on.
  // A failure leaves the block out: the page reads as it did before Special.
  const special = await specialShown(admin, input.special === true, config)
    ? await readSpecialBlock(admin, {
      placeId,
      livemode,
      currency,
      lines: lineRows ? lineRows[2] : null,
      catalogBase,
      block: (pending, approvedWaiting) =>
        creditLineBlock({
          canEdit,
          contractSigned: onboarding.credit_account_signed === true,
          supported: catalogBase ? catalogBase.supported : null,
          pending,
          approvedWaiting,
          fxError: catalogBase ? catalogBase.fx_error?.code ?? null : "fx_unavailable",
        }),
      signer: { name: signerName(user.raw?.user_metadata), email: user.email ?? null },
      bonus: voucherBonusFrom(cashback, prices),
      settings,
      charging,
      paused: config.buying_paused,
    }).catch((err) => {
      console.error(`[business-payments-get] special: ${errorMessage(err)}`);
      return null;
    })
    : null;
  const cardColor = await cardColorP;
  timer.log(placeId);
  return json({
    ok: true,
    can_edit: canEdit,
    google,
    cashback,
    catalog,
    fee_bps,
    // MESITA-6713: the Mesita fee each payment carries, for the Switches
    // table; a voucher's is the place's own when its line fixed one.
    // A bill carries no fee: no card pays one (MESITA-8096).
    fee_rates: { bill_bps: 0, voucher_bps: fee_bps ?? MESITA_FEE_BPS_VOUCHER, bid_bps: MESITA_FEE_BPS_BID },
    // MESITA-7065: whether a charge carries that fee today (fee.ts, the one
    // switch). Off, the place receives the whole price and the page says so.
    fee_charged: config.collect_fee,
    ...sale,
    // MESITA-7108: a new owner has not signed, so nothing on credit sells.
    ...(contract.new_owner && state.vouchers_on_sale ? { vouchers_on_sale: false, vouchers_paused: "new_owner" } : {}),
    // MESITA-7125: the owner signed a text that asks for a guarantor, who has not.
    ...(!contract.new_owner && guarantor?.blocks_sales && state.vouchers_on_sale ? { vouchers_on_sale: false, vouchers_paused: "guarantor" } : {}),
    test_mode: !paymentsLivemode(),
    account: { ...accountView(account, paymentsLivemode()), pending: (await pendingP).view },
    settings,
    // MESITA-8097: the place's card, for the colour picker and its preview.
    card: cardColor ? { color: cardColor, name: placeRow?.name ?? null, photo: placeRow?.photo ?? null } : null,
    currency,
    currency_open: await currencyOpenP,
    credit_limit,
    credit_lines,
    credit_line_catalog,
    stock,
    instagram_url,
    timezone,
    contract: { ...contract, text: (await termsP).text },
    guarantor,
    credits_balance,
    came_back,
    ledger,
    commerce,
    ...(special ? { special } : {}),
    cash_due: (dueRows ?? []).map((row) => ({
      attempt_id: row.id,
      cash_cents: row.cash_cents,
      credit_cents: row.credit_cents,
      guest_label: row.guest_label,
      created_at: row.held_at,
    })),
  });
}
