// business-payments-get's page (MESITA-5448): Business › Payments. One load
// (payments-page-load.ts), the views over it (payments-page-views.ts), and
// the reply.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import type { Timer } from "../core/timing.ts";
import { accountView } from "./payments.ts";
import { googleOfferView, readGoogleOpens } from "./google-offer.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { errorMessage } from "../core/errors.ts";
import { catalogLines, vouchersOnSale } from "../wallet/vouchers.ts";
import { placeFeeBps } from "../wallet/fee.ts";
import { MESITA_FEE_BPS_BID, MESITA_FEE_BPS_VOUCHER } from "../wallet/money.ts";
import { voucherBonusFrom } from "../wallet/cashback.ts";
import { moneyState } from "../wallet/money-state.ts";
import { specialShown } from "../wallet/special.ts";
import { readSpecialBlock } from "./payments-special.ts";
import { type CreditLineView, lineState, lineViews } from "./credit-lines-views.ts";
import { markCatalogOptions } from "./credit-lines-catalog.ts";
import { placeZone } from "../core/local-time.ts";
import { putApprovedLimitLive } from "./credit-line-go-live.ts";
import { loadPaymentsPage } from "./payments-page-load.ts";
import {
  cashDueView,
  creditLimitView,
  creditLineBlock,
  creditRoom,
  creditsBalanceView,
  salesPause,
  signerName,
  stockView,
  voucherSplits,
} from "./payments-page-views.ts";

type PageLoad = Awaited<ReturnType<typeof loadPaymentsPage>>;

/** MESITA-7407: Mesita approved the limit before Stripe was ready, and Stripe
 *  is ready now: it goes live here, once; true when it did, and the page is
 *  read again with it. account.updated does the same; this is its safety net.
 *  A failure leaves the page as it is; the next read tries again. */
async function openApprovedLimit(admin: SupabaseClient, placeId: string, { onboarding, lineRows }: PageLoad): Promise<boolean> {
  const waits = onboarding.stripe_ready === true && onboarding.credit_account_signed === true &&
    lineRows !== null && [...lineRows[0], ...lineRows[2]].some((l) => lineState(l) === "approved");
  if (!waits) return false;
  return await putApprovedLimitLive(admin, placeId).catch((err) => {
    console.error(`[business-payments-get] balance limit: ${errorMessage(err)}`);
    return false;
  });
}

/** The Payments page for one place the caller may read. `canEdit` is
 *  canManage(access.role), decided by the door. */
export async function readPaymentsPage(
  ctx: { admin: SupabaseClient; user: AuthedUser; timer: Timer },
  input: {
    placeId: string;
    canEdit: boolean;
    /** MESITA-7718: the client sent `special: true`. */
    special?: boolean;
  },
): Promise<Response> {
  const { admin, user, timer } = ctx;
  const { placeId, canEdit } = input;
  const asksSpecial = input.special === true;
  const load = () => loadPaymentsPage({ admin, userId: user.id, timer }, { placeId, special: asksSpecial });

  let page = await load();
  if (await openApprovedLimit(admin, placeId, page)) page = await load();
  const { settings, contract, onboarding, placeRes, limitRes, profileRes, cashback, config, lineRows, prices, guarantor, cardColor } = page;
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  if (page.summaryRes.error) console.error(`[business-payments-get] place_credits_balance: ${page.summaryRes.error.message}`);
  if (limitRes.error) console.error(`[business-payments-get] place_credit_limit_info: ${limitRes.error.message}`);
  if (profileRes.error) console.error(`[business-payments-get] places: ${profileRes.error.message}`);

  const placeRow = placeRes.place;
  const profile = profileRes.data as { instagram_url?: unknown; google_place_id?: unknown; timezone?: unknown; lng?: unknown } | null;
  const currency = String(placeRow?.currency ?? "MXN").toUpperCase();
  const outstanding = page.waveB?.outstanding ?? null;
  const catalogBase = page.waveB?.catalogBase ?? null;
  const credit_limit = limitRes.error || outstanding === null ? null : creditLimitView(limitRes.data, outstanding, currency);
  const bonus = voucherBonusFrom(cashback, prices);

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
  const catalog = voucherSplits(catalogLines(currency.toLowerCase(), bonus), fee_bps);

  // MESITA-5134: the one Prepay flag, by the guest's own rule (moneyState,
  // the pause and the Credits Limit).
  const charging = onboarding.stripe_ready === true;
  const state = moneyState(settings, { charges_enabled: charging }, null);
  const sale = vouchersOnSale(state, config.buying_paused, creditRoom(credit_limit), catalog);
  const pause = salesPause(contract.new_owner, guarantor?.blocks_sales === true);

  // The balance limit's lines and whether the place may ask for one now; the
  // Special block asks the same over its own lines.
  const signer = { name: signerName(user.raw?.user_metadata), email: user.email };
  const blockFor = (pending: boolean, approvedWaiting: boolean) =>
    creditLineBlock({
      canEdit,
      contractSigned: onboarding.credit_account_signed === true,
      supported: catalogBase ? catalogBase.supported : null,
      pending,
      approvedWaiting,
      fxError: catalogBase ? catalogBase.fx_error?.code ?? null : "fx_unavailable",
    });
  const credit_lines: CreditLineView[] | null = lineRows ? lineViews(lineRows[0], currency, lineRows[1]) : null;
  const blocked_by = blockFor(
    credit_lines?.some((l) => l.state === "pending") ?? false,
    credit_lines?.some((l) => l.state === "approved") ?? false,
  );
  // Each size open or closed by the request door's own rule, over the rows of
  // this livemode read above.
  const credit_line_catalog = catalogBase
    ? {
      ...catalogBase,
      options: markCatalogOptions(catalogBase.options, lineRows ? lineRows[0] : null, catalogBase.fx?.rate ?? null),
      can_request: blocked_by === null,
      blocked_by,
      signer,
    }
    : null;

  // MESITA-7684: Commerce › Google's words, from the vouchers switched On,
  // and the opens its tagged link brought.
  const offerOf = (k: "voucher_200" | "voucher_1000" | "voucher_5000") => settings[k] === true ? { price_cents: catalog[k].price_cents, credit_cents: catalog[k].credit_cents } : null;
  const google = googleOfferView({
    placeId,
    googlePlaceId: profile?.google_place_id,
    currency,
    small: offerOf("voucher_200"),
    medium: offerOf("voucher_1000"),
    big: offerOf("voucher_5000"),
    opens: await readGoogleOpens(admin, placeId),
  });
  // MESITA-7726: Mesita Capital and the Special vouchers, one block beside
  // the page's own keys, only for a client that asks while the gate is on.
  // A failure leaves the block out: the page reads as it did before Special.
  const special = await specialShown(admin, asksSpecial, config)
    ? await readSpecialBlock(admin, {
      placeId,
      livemode: page.livemode,
      currency,
      lines: lineRows ? lineRows[2] : null,
      catalogBase,
      block: blockFor,
      signer: { ...signer, email: signer.email ?? null },
      bonus,
      settings,
      charging,
      paused: config.buying_paused,
    }).catch((err) => {
      console.error(`[business-payments-get] special: ${errorMessage(err)}`);
      return null;
    })
    : null;
  const instagram = typeof profile?.instagram_url === "string" ? profile.instagram_url.trim() : "";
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
    ...(pause && state.vouchers_on_sale ? { vouchers_on_sale: false, vouchers_paused: pause } : {}),
    test_mode: !paymentsLivemode(),
    account: { ...accountView(page.account, paymentsLivemode()), pending: page.pending.view },
    settings,
    // MESITA-8097: the place's card, for the colour picker and its preview.
    card: cardColor ? { color: cardColor, name: placeRow?.name ?? null, photo: placeRow?.photo ?? null } : null,
    currency,
    currency_open: page.currencyOpen,
    credit_limit,
    credit_lines,
    credit_line_catalog,
    stock: stockView(credit_limit, catalog),
    instagram_url: instagram || null,
    // A failed read still answers a zone: the longitude guess's last resort.
    timezone: placeZone(profile),
    contract: { ...contract, text: page.terms.text },
    guarantor,
    credits_balance: page.summaryRes.error ? null : creditsBalanceView(page.summaryRes.data),
    came_back: page.cameBack,
    ledger: page.ledger,
    commerce: page.commerce,
    ...(special ? { special } : {}),
    cash_due: cashDueView(page.dueRes.data),
  });
}
