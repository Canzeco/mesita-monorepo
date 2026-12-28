import { z } from "zod";

import { type CardColor, cardColorOf } from "@/generated/shared/lib/card-colors";
import { callBusiness } from "@/lib/edge";

import { readCreditLineCatalog, readCreditLines, type CreditLineCatalog, type CreditLineView } from "./credit";
import { commerceSchema, type CommerceAccount } from "./commerce";
import { contractSchema, type LoyaltyCardsContract } from "./credit-api";
import { guarantorSchema, type Guarantor } from "./guarantor";
import { readSpecialPayments, type SpecialPayments } from "./special";

// PAYMENTS' READ AND ITS DOORS (web-business lib/api/payments.ts:
// getPlacePayments, setPlacePayment, receiveGuestCash,
// startPaymentOnboarding). Every amount is the server's; the phone divides
// nothing. Credit's part of the read is ./credit's.

type PaymentKey =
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
/** The owner's switches, and Mesita's two above them (read-only here). */
export type PaymentSettings = Partial<Record<PaymentKey, boolean>> & { admin_vouchers_off?: boolean; admin_pay_off?: boolean };

const STAGES = ["none", "onboarding", "in_review", "connected", "action_needed", "payouts_paused", "restricted", "confirm"] as const;
export type StripeStage = (typeof STAGES)[number];

const account = z.object({
  other_mode: z.boolean().optional().catch(undefined),
  state: z.enum(["none", "onboarding", "ready", "restricted", "confirm"]).catch("onboarding"),
  /** MESITA-7108: another account being set up beside this one. */
  pending: z.object({ state: z.string() }).nullish().catch(null),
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
type VoucherLine = { price_cents: number; bonus_cents: number; credit_cents: number; bonus_after_sec: number | null; fee_cents: number | null; place_cents: number | null };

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

const read = z.object({
  can_edit: z.boolean().catch(false),
  test_mode: z.boolean().catch(false),
  account: account.catch({ state: "none", livemode: false, country: null, charges_enabled: false, details_submitted: false, payouts_enabled: false, requirements_due: 0 }),
  settings: settings.catch({}),
  /** MESITA-8097: null from an older server or a failed read: no picker. */
  card: z.object({ color: z.unknown().optional().transform(cardColorOf), name: z.string().nullish().catch(null), photo: z.string().nullish().catch(null) }).nullish().catch(null),
  currency: z.string().catch("MXN"),
  currency_open: z.boolean().catch(false),
  contract: contractSchema.nullish().catch(null),
  guarantor: guarantorSchema,
  stock: z.object({ room_cents: z.number(), left: z.record(z.string(), z.number()).catch({}) }).nullish().catch(null),
  cash_due: z.array(cashRow).catch([]),
  cashback: pkg.nullish().catch(null),
  catalog: z.record(z.string(), z.unknown()).catch({}),
  fee_bps: num,
  /** MESITA-6713/6726: Mesita's fee on each switch, the server's. */
  fee_rates: z.object({ bill_bps: z.number().min(0), voucher_bps: z.number().min(0), bid_bps: z.number().min(0) }).nullish().catch(null),
  vouchers_on_sale: z.boolean().optional().catch(undefined),
  vouchers_paused: z.enum(["off", "stripe", "paused", "no_line", "limit", "new_owner", "guarantor"]).nullish().catch(undefined),
  credit_limit: creditLimit.nullish().catch(null),
  credit_lines: z.unknown().optional(),
  credit_line_catalog: z.unknown().optional(),
  timezone: z.string().min(1).catch("America/Mexico_City"),
  commerce: commerceSchema.nullish().catch(null),
  special: z.unknown().optional(),
});

export type PlacePayments = {
  canEdit: boolean;
  testMode: boolean;
  account: PaymentAccount;
  settings: PaymentSettings;
  /** The place's card: its colour and what the preview draws (MESITA-8097). */
  card: { color: CardColor; name: string; photo: string | null } | null;
  currency: string;
  /** MESITA-7561: nothing locks the currency yet, so the terms let the owner pick it. */
  currencyOpen: boolean;
  /** Signed at the current terms version. */
  signed: boolean;
  contract: LoyaltyCardsContract;
  /** MESITA-7125: null while no guarantor is asked for. */
  guarantor: Guarantor | null;
  stock: { room_cents: number; left: Record<string, number> } | null;
  cashDue: CashDue[];
  package: OffersPackage | null;
  catalog: Partial<Record<"voucher_200" | "voucher_1000" | "voucher_5000", VoucherLine>>;
  feeBps: number | null;
  /** Mesita's fee per switch (MESITA-6726, the web's FeeRates); null from an older server. */
  feeRates: { bill_bps: number; voucher_bps: number; bid_bps: number } | null;
  onSale: boolean | undefined;
  paused: "off" | "stripe" | "paused" | "no_line" | "limit" | "new_owner" | "guarantor" | null | undefined;
  creditLimit: { limit_cents: number | null; outstanding_cents: number; currency: string; fee_bps: number | null } | null;
  lines: CreditLineView[];
  creditCatalog: CreditLineCatalog | null;
  timezone: string;
  /** MESITA-7124: the Merchant account, when it ended or its owner may end
   *  it; else null. */
  commerce: CommerceAccount | null;
  /** MESITA-7726: Mesita Capital and the Special vouchers; null while the
   *  Special gate is off (the server then sends none). */
  special: SpecialPayments | null;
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
  const d = await callBusiness("business-payments-get", { place_id: placeId, lang, special: true }, read, { signal });
  return {
    canEdit: d.can_edit,
    testMode: d.test_mode,
    account: d.account,
    settings: d.settings,
    card: d.card ? { color: d.card.color, name: d.card.name ?? "", photo: d.card.photo ?? null } : null,
    currency: d.currency.toUpperCase(),
    currencyOpen: d.currency_open,
    signed: d.contract?.signed === true,
    contract: d.contract ?? { signed: false, signed_at: null, terms_version: null },
    guarantor: d.guarantor ?? null,
    stock: d.stock ?? null,
    cashDue: d.cash_due,
    package: d.cashback ?? null,
    catalog: readCatalog(d.catalog),
    feeBps: d.fee_bps ?? null,
    feeRates: d.fee_rates ?? null,
    onSale: d.vouchers_on_sale,
    paused: d.vouchers_paused,
    creditLimit: d.credit_limit ? { ...d.credit_limit, currency: d.credit_limit.currency.toUpperCase(), fee_bps: d.credit_limit.fee_bps ?? null } : null,
    lines: readCreditLines(d.credit_lines),
    creditCatalog: readCreditLineCatalog(d.credit_line_catalog),
    timezone: d.timezone,
    commerce: d.commerce ?? null,
    special: readSpecialPayments(d.special),
  };
}

/** One switch, one key a call (business-payment-set). */
export async function setPayment(placeId: string, key: PaymentKey, enabled: boolean): Promise<PaymentSettings> {
  const r = await callBusiness("business-payment-set", { place_id: placeId, key, enabled }, z.object({ settings }));
  return r.settings;
}

/** The colour of the place's card, saved by the switches' door (MESITA-8097). */
export async function setCardColor(placeId: string, color: CardColor): Promise<CardColor> {
  const r = await callBusiness("business-payment-set", { place_id: placeId, card_color: color }, z.object({ card_color: z.unknown().optional().transform(cardColorOf) }));
  return r.card_color;
}

/** Cash a guest handed over, marked received at the amount shown. */
export async function receiveCash(placeId: string, attemptId: string, amountCents: number): Promise<void> {
  await callBusiness("business-cash-receive", { place_id: placeId, attempt_id: attemptId, amount_cents: amountCents }, z.object({}).passthrough());
}

/** Stripe's hosted setup, coming back to `returnUrl`; with `replace`,
 *  another account's, beside the current one. */
export async function startOnboarding(placeId: string, returnUrl: string, replace = false): Promise<string> {
  const r = await callBusiness("business-payment-onboarding-start", { place_id: placeId, return_url: returnUrl, ...(replace ? { replace: true } : {}) }, z.object({ url: z.string().url() }));
  return r.url;
}

/** The new owner keeps the connected Stripe account (MESITA-7108). */
export async function confirmAccount(placeId: string): Promise<void> {
  await callBusiness("business-payment-account-confirm", { place_id: placeId }, z.object({}).passthrough());
}
