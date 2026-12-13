import { z } from "zod";

import { callBusiness } from "@/lib/edge";

import { readCatalog as readCreditCatalog, readCreditLines, type CreditLineCatalog, type CreditLineView } from "./credit";
import { contractSchema, type LoyaltyCardsContract } from "./credit-api";
import { readLedger, type Ledger } from "./ledger";

// PAYMENTS' READ AND ITS DOORS (web-business lib/business-api.ts:
// getPlacePayments, setPlacePayment, receiveGuestCash,
// startPaymentOnboarding). Every amount is the server's; the phone divides
// nothing. Credit's part of the read is ./credit's.

export type PaymentKey =
  | "stripe_payments"
  | "loyalty_cards"
  | "cash_payments"
  | "pay_cards"
  | "prepayments"
  | "voucher_200"
  | "voucher_1000"
  | "voucher_5000"
  /** MESITA-6544: Payments › Bids, Take bids (default On). */
  | "bids";
/** The owner's switches, and Mesita's two above them (read-only here).
 *  `voucher_welcome` is no switch since MESITA-6514 (set-payment refuses it);
 *  the server still answers it, always false. */
export type PaymentSettings = Partial<Record<PaymentKey, boolean>> & { voucher_welcome?: boolean; admin_vouchers_off?: boolean; admin_pay_off?: boolean };

export type StripeStage = "none" | "onboarding" | "in_review" | "connected" | "action_needed" | "payouts_paused" | "restricted";
const STAGES = ["none", "onboarding", "in_review", "connected", "action_needed", "payouts_paused", "restricted"] as const;

const account = z.object({
  other_mode: z.boolean().optional().catch(undefined),
  state: z.enum(["none", "onboarding", "ready", "restricted"]).catch("onboarding"),
  stage: z.enum(STAGES).optional().catch(undefined),
  livemode: z.boolean().catch(false),
  country: z.string().nullish().catch(null),
  charges_enabled: z.boolean().catch(false),
  // Read by Admin's Place States (stripeState) when no stage is sent.
  details_submitted: z.boolean().catch(false),
  payouts_enabled: z.boolean().catch(false),
  requirements_due: z.number().catch(0),
});
export type PaymentAccount = z.infer<typeof account>;

const num = z.number().nullish().catch(null);
const line = z.object({
  price_cents: z.number(),
  bonus_cents: z.number(),
  credit_cents: z.number(),
  bonus_after_sec: num,
  fee_cents: num,
  place_cents: num,
});
/** One voucher's catalog line and how one sale of it divides. */
export type VoucherLine = { price_cents: number; bonus_cents: number; credit_cents: number; bonus_after_sec: number | null; fee_cents: number | null; place_cents: number | null };

const pkg = z.object({ returning_bps: z.number(), small_bonus_bps: z.number(), medium_bonus_bps: z.number(), big_bonus_bps: z.number() });
export type OffersPackage = z.infer<typeof pkg>;

const settings = z.record(z.string(), z.unknown()).transform((o): PaymentSettings => {
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === "boolean") out[k] = v;
  return out;
});

const cashRow = z.object({
  attempt_id: z.string(),
  cash_cents: z.number(),
  credit_cents: z.number().optional().catch(undefined),
  guest_label: z.string().catch("Guest"),
  created_at: z.string(),
});
export type CashDue = z.infer<typeof cashRow>;

const creditLimit = z.object({
  limit_cents: z.number().nullable().catch(null),
  outstanding_cents: z.coerce.number().catch(0),
  currency: z.string().catch("MXN"),
  tier: z.literal("credit_lines"),
  fee_bps: z.number().nullish().catch(null),
});

// MESITA-6648: Mesita's 10% on bids, charged to the place's card monthly.
const bidFee = z.object({
  owed_cents: z.number().catch(0),
  currency: z.string().regex(/^[A-Za-z]{3}$/).catch("MXN"),
  open: z.object({
    amount_cents: z.number(),
    status: z.enum(["pending", "paid", "failed", "no_card"]),
    tried_at: z.string().nullish().catch(null),
  }).nullish().catch(null),
  paused: z.boolean().catch(false),
  last_paid: z.object({ amount_cents: z.number(), paid_at: z.string() }).nullish().catch(null),
  card: z.object({ brand: z.string().nullish(), last4: z.string().nullish() }).nullish().catch(null),
});
export type PlaceBidFee = z.infer<typeof bidFee>;

const read = z.object({
  can_edit: z.boolean().catch(false),
  bid_fee: bidFee.nullish().catch(null),
  test_mode: z.boolean().catch(false),
  account: account.catch({ state: "none", livemode: false, country: null, charges_enabled: false, details_submitted: false, payouts_enabled: false, requirements_due: 0 }),
  settings: settings.catch({}),
  currency: z.string().catch("MXN"),
  contract: contractSchema.nullish().catch(null),
  stock: z.object({ room_cents: z.number(), left: z.record(z.string(), z.number()).catch({}) }).nullish().catch(null),
  cash_due: z.array(cashRow).catch([]),
  cashback: pkg.nullish().catch(null),
  catalog: z.record(z.string(), z.unknown()).catch({}),
  fee_bps: num,
  /** MESITA-6713/6726: Mesita's fee on each switch, the server's. */
  fee_rates: z.object({ bill_bps: z.number().min(0), voucher_bps: z.number().min(0), bid_bps: z.number().min(0) }).nullish().catch(null),
  vouchers_on_sale: z.boolean().optional().catch(undefined),
  vouchers_paused: z.enum(["off", "stripe", "paused", "no_line", "limit"]).nullish().catch(undefined),
  credit_limit: creditLimit.nullish().catch(null),
  credit_lines: z.unknown().optional(),
  credit_line_catalog: z.unknown().optional(),
  credit_questionnaire: z.unknown().optional(),
  timezone: z.string().min(1).catch("America/Mexico_City"),
  ledger: z.unknown().optional(),
});

export type PlacePayments = {
  canEdit: boolean;
  /** MESITA-6648: null with the bid_fee_charge flag off. */
  bidFee: PlaceBidFee | null;
  testMode: boolean;
  account: PaymentAccount;
  settings: PaymentSettings;
  currency: string;
  /** Signed at the current terms version. */
  signed: boolean;
  contract: LoyaltyCardsContract;
  stock: { room_cents: number; left: Record<string, number> } | null;
  cashDue: CashDue[];
  package: OffersPackage | null;
  catalog: Partial<Record<"voucher_200" | "voucher_1000" | "voucher_5000", VoucherLine>>;
  feeBps: number | null;
  /** Mesita's fee per switch (MESITA-6726, the web's FeeRates); null from an older server. */
  feeRates: { bill_bps: number; voucher_bps: number; bid_bps: number } | null;
  onSale: boolean | undefined;
  paused: "off" | "stripe" | "paused" | "no_line" | "limit" | null | undefined;
  creditLimit: { limit_cents: number | null; outstanding_cents: number; currency: string; fee_bps: number | null } | null;
  /** The credit lines' states: whether one is live or pending. */
  lineStates: string[];
  lines: CreditLineView[];
  creditCatalog: CreditLineCatalog | null;
  timezone: string;
  /** MESITA-6649: the fee breakdown; null when the read failed. */
  ledger: Ledger | null;
};

/** The catalog's lines; a split that does not add up to the price is no
 *  split (never shown half right), as on web readCatalog. */
function readCatalog(raw: Record<string, unknown>): PlacePayments["catalog"] {
  const out: PlacePayments["catalog"] = {};
  for (const k of ["voucher_200", "voucher_1000", "voucher_5000"] as const) {
    const l = line.safeParse(raw[k]);
    if (!l.success) continue;
    const fee = l.data.fee_cents ?? null;
    const place = l.data.place_cents ?? null;
    const split = fee !== null && place !== null && fee + place === l.data.price_cents;
    out[k] = {
      price_cents: l.data.price_cents,
      bonus_cents: l.data.bonus_cents,
      credit_cents: l.data.credit_cents,
      bonus_after_sec: l.data.bonus_after_sec ?? null,
      fee_cents: split ? fee : null,
      place_cents: split ? place : null,
    };
  }
  return out;
}

export async function getPayments(placeId: string, lang: string, signal?: AbortSignal): Promise<PlacePayments> {
  const d = await callBusiness("business-payments-get", { place_id: placeId, lang }, read, { signal });
  const lines = readCreditLines(d.credit_lines);
  return {
    canEdit: d.can_edit,
    bidFee: d.bid_fee ?? null,
    testMode: d.test_mode,
    account: d.account,
    settings: d.settings,
    currency: d.currency.toUpperCase(),
    signed: d.contract?.signed === true,
    contract: d.contract ?? { signed: false, signed_at: null, terms_version: null },
    stock: d.stock ?? null,
    cashDue: d.cash_due,
    package: d.cashback ?? null,
    catalog: readCatalog(d.catalog),
    feeBps: d.fee_bps ?? null,
    feeRates: d.fee_rates ?? null,
    onSale: d.vouchers_on_sale,
    paused: d.vouchers_paused,
    creditLimit: d.credit_limit ? { ...d.credit_limit, currency: d.credit_limit.currency.toUpperCase(), fee_bps: d.credit_limit.fee_bps ?? null } : null,
    lineStates: lines.map((l) => l.state),
    lines,
    creditCatalog: readCreditCatalog(d.credit_line_catalog, d.credit_questionnaire),
    timezone: d.timezone,
    ledger: readLedger(d.ledger),
  };
}

/** One switch, one key a call (business-payment-set). */
export async function setPayment(placeId: string, key: PaymentKey, enabled: boolean): Promise<PaymentSettings> {
  const r = await callBusiness("business-payment-set", { place_id: placeId, key, enabled }, z.object({ settings }));
  return r.settings;
}

/** Cash a guest handed over, marked received at the amount shown. */
export async function receiveCash(placeId: string, attemptId: string, amountCents: number): Promise<void> {
  await callBusiness("business-cash-receive", { place_id: placeId, attempt_id: attemptId, amount_cents: amountCents }, z.object({}).passthrough());
}

/** MESITA-6648: Stripe's card page for Mesita's fee (setup mode). */
export async function startFeeCardSetup(placeId: string, returnUrl: string): Promise<string> {
  const r = await callBusiness("business-fee-card-setup", { place_id: placeId, return_url: returnUrl }, z.object({ url: z.string().url() }));
  return r.url;
}

/** MESITA-6648: back from the card page: store the card, retry an unpaid
 *  charge, answer the row as it stands. */
export async function syncFeeCard(placeId: string): Promise<PlaceBidFee> {
  const r = await callBusiness("business-fee-card-sync", { place_id: placeId }, z.object({ bid_fee: bidFee }));
  return r.bid_fee;
}

/** Stripe's hosted setup, coming back to `returnUrl`. */
export async function startOnboarding(placeId: string, returnUrl: string): Promise<string> {
  const r = await callBusiness("business-payment-onboarding-start", { place_id: placeId, return_url: returnUrl }, z.object({ url: z.string().url() }));
  return r.url;
}
