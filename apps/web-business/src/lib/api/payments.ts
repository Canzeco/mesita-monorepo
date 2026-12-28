"use server";

// The Payments page: its one read (Stripe, switches, agreement, offers,
// credit limit) and its doors (switches, agreement, Stripe, cash received).
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type CardColor, cardColorOf } from "@mesita/place-profile/lib/card-colors";
import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import { type CreditLineCatalog, type CreditLineView, readCreditLineCatalog, readCreditLines } from "@/lib/credit-lines";
import { type PlaceCommerce, readPlaceCommerce } from "@/lib/commerce-account";
import { type Guarantor, readGuarantor } from "@/lib/guarantor";
import { readSpecialPayments, type SpecialPayments } from "@/lib/special";

// ── Payments (MESITA-3296) ──────────────────────────────────────────────

/** The owner's switches. `pay_cards` is the Mesita Payments switch (MESITA-3396; the key is
 *  never renamed, renaming resets live config). Cash and Credits left with
 *  MESITA-3408. Mirrors PAYMENT_KEYS in
 *  supabase/supabase/functions/_shared/business/payments-settings.ts. */
/** The owner's on/off switches (docs/places/place-states.md, MESITA-3589): Loyalty Cards, Pay
 *  Bill (`cash_payments`, MESITA-5605), Mesita Payments (`pay_cards`), Mesita Prepayments
 *  (`prepayments`, MESITA-3597) and its three vouchers; `stripe_payments` and
 *  `bids` are below. */
export type PaymentKey =
  /** MESITA-3946: Accept Stripe Payments, over App Payments and App Prepayments. */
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
/** `admin_vouchers_off` and `admin_pay_off` are Mesita's switches above the
 *  owner's (MESITA-5557): read-only here, never a key this app sets; absent
 *  from an older server. */
export type PaymentSettings = Record<PaymentKey, boolean> & { admin_vouchers_off?: boolean; admin_pay_off?: boolean };
/** The Loyalty Cards Agreement (MESITA-3589), independent of Stripe. */
/** `signed` only at the current terms version (MESITA-5134); `outdated`: an
 *  older version is live, so the place signs the new one. */
export type LoyaltyCardsContract = {
  signed: boolean;
  outdated?: boolean;
  /** MESITA-7108: the place has a new owner, who has not signed. */
  new_owner?: boolean;
  signed_at: string | null;
  terms_version: string | null;
  /** The text to sign: the current version. */
  text?: string;
  /** MESITA-5604: the live signature's signer and the exact text it signed
   *  (matched by its stored hash); null when unknown, never a newer text. */
  signed_by_email?: string | null;
  signed_text?: string | null;
  /** MESITA-5895: Mesita staff signed for the place; the email is then null
   *  and the page says "by Mesita". */
  signed_by_mesita?: boolean;
};
/** The Stripe Account's seven values (docs/places/place-states.md). */
export type StripeStage = "none" | "onboarding" | "in_review" | "connected" | "action_needed" | "payouts_paused" | "restricted" | "confirm";
/** MESITA-7108: another Stripe account being set up beside the current one. */
type PendingAccount = { state: string; stage: string; requirements_due: number };
export type PaymentAccount = {
  /** The stored account is from the other Stripe mode (a test account while
   *  payments run live, MESITA-6246): `state` reads none, and Connect Stripe
   *  replaces it. Older servers lack it. */
  other_mode?: boolean;
  /** `confirm` (MESITA-7108): a new owner keeps this account or connects
   *  another before cards work again. */
  state: "none" | "onboarding" | "ready" | "restricted" | "confirm";
  pending?: PendingAccount | null;
  /** docs/places/place-states.md's seven values; older servers lack it. */
  stage?: StripeStage;
  livemode: boolean;
  country: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  requirements_due: number;
};
/** Mesita's fee on each payment, in basis points (business-payments-get). */
type FeeRates = { bill_bps: number; voucher_bps: number; bid_bps: number };

function readFeeRates(raw: unknown): FeeRates | null {
  const o = (raw ?? null) as Record<string, unknown> | null;
  if (!o) return null;
  const ok = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0;
  return ok(o.bill_bps) && ok(o.voucher_bps) && ok(o.bid_bps) ? { bill_bps: o.bill_bps as number, voucher_bps: o.voucher_bps as number, bid_bps: o.bid_bps as number } : null;
}

export type PlaceCardLook = { color: CardColor; name: string | null; photo: string | null };

function readCard(raw: unknown): PlaceCardLook | null {
  const o = (raw ?? null) as Record<string, unknown> | null;
  if (!o) return null;
  return { color: cardColorOf(o.color), name: typeof o.name === "string" ? o.name : null, photo: typeof o.photo === "string" ? o.photo : null };
}

export type PlacePayments = {
  can_edit: boolean;
  test_mode: boolean;
  account: PaymentAccount;
  settings: PaymentSettings;
  /** MESITA-8097: the place's card, its colour and what the preview draws; null
   *  from an older server or when its read failed (no picker). */
  card: PlaceCardLook | null;
  /** MESITA-3913: the one currency of this place's Loyalty Cards, from its
   *  country ("MXN", "USD"). Older servers lack it: MXN. */
  currency: string;
  /** MESITA-7561: nothing locks the currency yet, so the terms let the owner
   *  pick it. Older servers lack it: locked. */
  currency_open: boolean;
  /** The Loyalty Cards Agreement (MESITA-3589); older servers lack it. */
  contract?: LoyaltyCardsContract;
  /** MESITA-7125: null while no guarantor is asked for. */
  guarantor: Guarantor | null;
  /** MESITA-5300: the room left under the Credits Limit and how many of each
   *  voucher fit in it, alone; null when the limit is unknown. */
  stock?: { room_cents: number; left: Partial<Record<PaymentKey, number>> } | null;
  /** MESITA-3946: credit guests hold here now; null when the read failed. */
  credits_balance: { available_cents: number; pending_cents: number } | null;
  /** MESITA-4502: cash amounts waiting for Received. Not tickets. */
  cash_due?: { attempt_id: string; cash_cents: number; credit_cents?: number; guest_label: string; created_at: string }[];
  /** MESITA-5134: the package every place runs (the `cashback_defaults`
   *  row, sent as `cashback`), in basis points; null when the server sent
   *  none (the Offers table then shows the seed numbers). Read-only here:
   *  Mesita sets it in Admin › Offers. */
  package: OffersPackage | null;
  /** MESITA-5134: the package's voucher lines in the place's currency (the
   *  server's prices; the table never works one out). Empty from an older
   *  server. */
  catalog: Partial<Record<"voucher_200" | "voucher_1000" | "voucher_5000", VoucherLine>>;
  /** MESITA-5695: the place's own fee in basis points, the one the buy
   *  charges; null when the server could not read it (or an older server). */
  fee_bps: number | null;
  /** MESITA-6713: the Mesita fee each payment carries (basis points), for
   *  Payments › Switches; null from an older server. */
  fee_rates: FeeRates | null;
  /** MESITA-7065: whether charges carry Mesita's fee today
   *  (`money_config.collect_fee`). Off, the place receives the whole price. */
  fee_charged: boolean;
  /** MESITA-5134: the one Prepay flag and why not (the paused banner);
   *  absent from an older server. */
  vouchers_on_sale?: boolean;
  vouchers_paused?: "off" | "stripe" | "paused" | "no_line" | "limit" | "new_owner" | "guarantor" | null;
  /** MESITA-5409: the limit (Σ live rows), what guests hold and
   *  Mesita's fee today; null when the read failed (the box hides). */
  credit_limit: CreditLimit | null;
  /** MESITA-5409: every balance limit row, oldest first; null from an older server. */
  credit_lines: CreditLineView[] | null;
  /** MESITA-5409: the request box (today's rate, the catalog, the fee, the terms). */
  credit_line_catalog: CreditLineCatalog | null;
  /** MESITA-5975: the place's IANA zone, the clock its cash due prints in;
   *  America/Mexico_City from an older server (the server's own last resort). */
  timezone: string;
  /** MESITA-7124: the place's Merchant account, when there is something to
   *  show: it ended, or its owner may end it; else null. */
  commerce: PlaceCommerce | null;
  /** MESITA-7684: Commerce › Google. Null from an older server. */
  google: GoogleOffer | null;
  /** MESITA-7726: Mesita Capital and the Special vouchers. Null while the
   *  Special gate is off (the server then sends none): nothing Special draws. */
  special: SpecialPayments | null;
};

/** The Offer a place posts on Google (business-payments-get's `google`): its
 *  words in each language (null: no voucher is On), the tagged link, and the
 *  opens that link brought in 30 days (null: the count could not be read). */
export type GoogleOfferText = { title: string; details: string };
export type GoogleOffer = {
  texts: Record<"en" | "es-MX", GoogleOfferText> | null;
  link: string;
  google_place_id: string | null;
  days: number;
  opens_30d: number | null;
};

function readGoogleOffer(v: unknown): GoogleOffer | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.link !== "string" || typeof o.days !== "number") return null;
  const text = (x: unknown): GoogleOfferText | null => {
    const t = (x ?? null) as Record<string, unknown> | null;
    return t && typeof t.title === "string" && typeof t.details === "string" ? { title: t.title, details: t.details } : null;
  };
  const raw = (o.texts ?? null) as Record<string, unknown> | null;
  const en = raw ? text(raw.en) : null;
  const es = raw ? text(raw["es-MX"]) : null;
  return {
    texts: en && es ? { en, "es-MX": es } : null,
    link: o.link,
    google_place_id: typeof o.google_place_id === "string" ? o.google_place_id : null,
    days: o.days,
    opens_30d: typeof o.opens_30d === "number" ? o.opens_30d : null,
  };
}

/** MESITA-5134: the one package, in basis points. `returning_bps` is the
 *  cashback (a renamed key resets live config). */
export type OffersPackage = {
  returning_bps: number;
  small_bonus_bps: number;
  medium_bonus_bps: number;
  big_bonus_bps: number;
};

function readPackage(v: unknown): OffersPackage | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const keys = ["returning_bps", "small_bonus_bps", "medium_bonus_bps", "big_bonus_bps"] as const;
  if (!keys.every((k) => typeof o[k] === "number")) return null;
  return Object.fromEntries(keys.map((k) => [k, o[k] as number])) as OffersPackage;
}

/** One voucher's catalog line (MESITA-5134) and how one sale of it divides
 *  (MESITA-5695): `fee_cents` is Mesita's, `place_cents` the place's, the two
 *  add up to `price_cents`; both null when the server sent no split.
 *  `bonus_after_sec` is the bonus wait; null from an older server. */
type VoucherLine = {
  price_cents: number;
  bonus_cents: number;
  credit_cents: number;
  bonus_after_sec: number | null;
  fee_cents: number | null;
  place_cents: number | null;
};

const num = (x: unknown) => (typeof x === "number" ? x : null);

function readCatalog(v: unknown): PlacePayments["catalog"] {
  const out: PlacePayments["catalog"] = {};
  if (!v || typeof v !== "object") return out;
  for (const k of ["voucher_200", "voucher_1000", "voucher_5000"] as const) {
    const l = (v as Record<string, unknown>)[k] as Record<string, unknown> | undefined;
    if (l && typeof l.price_cents === "number" && typeof l.bonus_cents === "number" && typeof l.credit_cents === "number") {
      // A split that does not add up to the price is no split (never shown half right).
      const fee = num(l.fee_cents);
      const place = num(l.place_cents);
      const split = fee !== null && place !== null && fee + place === l.price_cents;
      out[k] = {
        price_cents: l.price_cents,
        bonus_cents: l.bonus_cents,
        credit_cents: l.credit_cents,
        bonus_after_sec: num(l.bonus_after_sec),
        fee_cents: split ? fee : null,
        place_cents: split ? place : null,
      };
    }
  }
  return out;
}

/** MESITA-5409: the limit is the sum of the place's live balance limit rows
 *  (tier credit_lines); fee_bps is Mesita's fee today and fee_line_id the
 *  line it comes from (null: no line, so the Admin fee; a carried-over line
 *  holds it at 5%). */
export type CreditLimit = {
  limit_cents: number | null;
  outstanding_cents: number;
  currency: string;
  tier: "credit_lines";
  fee_bps: number | null;
  fee_line_id: string | null;
};

function readCreditLimit(v: unknown): CreditLimit | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.tier !== "credit_lines") return null;
  return {
    limit_cents: typeof o.limit_cents === "number" ? o.limit_cents : null,
    outstanding_cents: Number(o.outstanding_cents) || 0,
    currency: typeof o.currency === "string" ? o.currency.toUpperCase() : "MXN",
    tier: "credit_lines",
    fee_bps: typeof o.fee_bps === "number" ? o.fee_bps : null,
    fee_line_id: typeof o.fee_line_id === "string" ? o.fee_line_id : null,
  };
}

/** The Stripe account as Stripe last said it stands, and every switch. */
export async function getPlacePayments(placeId: string): Promise<Result<PlacePayments>> {
  // MESITA-7726: `special: true` says this console knows Special vouchers;
  // the server answers them only while the gate is on.
  const r = await efInvoke<PlacePayments>("business-payments-get", { place_id: placeId, special: true });
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: {
      can_edit: r.data.can_edit,
      test_mode: r.data.test_mode,
      account: r.data.account,
      settings: r.data.settings,
      card: readCard((r.data as { card?: unknown }).card),
      currency: typeof r.data.currency === "string" ? r.data.currency.toUpperCase() : "MXN",
      currency_open: r.data.currency_open === true,
      // MESITA-3599: dropped here, every reload read the signed agreement as "Not signed".
      contract: r.data.contract,
      guarantor: readGuarantor((r.data as { guarantor?: unknown }).guarantor),
      credits_balance: r.data.credits_balance
        ? {
            available_cents: Number(r.data.credits_balance.available_cents) || 0,
            pending_cents: Number(r.data.credits_balance.pending_cents) || 0,
          }
        : null,
      cash_due: Array.isArray(r.data.cash_due) ? r.data.cash_due : [],
      package: readPackage((r.data as { cashback?: unknown }).cashback),
      catalog: readCatalog((r.data as { catalog?: unknown }).catalog),
      fee_bps: num((r.data as { fee_bps?: unknown }).fee_bps),
      fee_rates: readFeeRates((r.data as { fee_rates?: unknown }).fee_rates),
      fee_charged: (r.data as { fee_charged?: unknown }).fee_charged === true,
      ...(typeof r.data.vouchers_on_sale === "boolean" ? { vouchers_on_sale: r.data.vouchers_on_sale } : {}),
      ...(["off", "stripe", "paused", "no_line", "limit", "new_owner", "guarantor", null].includes(r.data.vouchers_paused as string | null) ? { vouchers_paused: r.data.vouchers_paused } : {}),
      credit_limit: readCreditLimit(r.data.credit_limit),
      credit_lines: readCreditLines((r.data as { credit_lines?: unknown }).credit_lines),
      credit_line_catalog: readCreditLineCatalog((r.data as { credit_line_catalog?: unknown }).credit_line_catalog),
      timezone: typeof r.data.timezone === "string" && r.data.timezone ? r.data.timezone : "America/Mexico_City",
      google: readGoogleOffer((r.data as { google?: unknown }).google),
      commerce: readPlaceCommerce((r.data as { commerce?: unknown }).commerce),
      special: readSpecialPayments((r.data as { special?: unknown }).special),
    },
  };
}

/** The place marks a guest's cash amount received (business-cash-receive,
 *  MESITA-4502): the closed ticket is written; a second tap returns the first
 *  outcome; a mismatched amount writes nothing. */
export async function receiveGuestCash(placeId: string, attemptId: string, amountCents: number): Promise<Result<{ outcome: string }>> {
  const r = await efInvoke<{ outcome: string }>("business-cash-receive", {
    place_id: placeId,
    attempt_id: attemptId,
    amount_cents: amountCents,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { outcome: r.data.outcome } };
}

/** One switch a call: a way to pay or one voucher; returns every switch as it
 *  now stands (MESITA-5134: each `voucher_*` offer is its own key;
 *  `loyalty_cards`, Cashback, is refused, MESITA-5145). Turning an offer on needs the
 *  credits agreement at the current version (409 `needs_contract`) and
 *  Stripe charging (409 `needs_stripe`); off is always allowed. A refusal
 *  carries its code; 500 `internal` (or no answer, code null) means the
 *  outcome is unknown. */
export async function setPlacePayment(placeId: string, key: PaymentKey, enabled: boolean): Promise<Result<PaymentSettings>> {
  const r = await efInvoke<{ settings: PaymentSettings }>("business-payment-set", { place_id: placeId, key, enabled });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.settings };
}

/** The colour of the place's card (MESITA-8097), saved by the switches' door. */
export async function setPlaceCardColor(placeId: string, color: CardColor): Promise<Result<CardColor>> {
  const r = await efInvoke<{ card_color: CardColor }>("business-payment-set", { place_id: placeId, card_color: color });
  if (!r.ok) return fail(r);
  return { ok: true, data: cardColorOf(r.data.card_color) };
}

/** The owner agrees to the Loyalty Cards Agreement (MESITA-3589). */
/** MESITA-7561: `currency` is the owner's pick in the terms (MXN, USD or CAD);
 *  the signature locks it. */
export async function signLoyaltyCardsContract(placeId: string, currency?: string): Promise<Result<LoyaltyCardsContract>> {
  const r = await efInvoke<{ contract: LoyaltyCardsContract }>("business-loyalty-cards-contract-sign", { place_id: placeId, ...(currency ? { currency } : {}) });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.contract };
}

/** Creates the place's Stripe account if it has none and answers Stripe's
 *  hosted setup; with `replace`, another account's, beside the current one. */
export async function startPaymentOnboarding(placeId: string, returnUrl: string, replace = false): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url: string }>("business-payment-onboarding-start", { place_id: placeId, return_url: returnUrl, ...(replace ? { replace: true } : {}) });
  if (!r.ok) return fail(r);
  return { ok: true, data: { url: r.data.url } };
}

/** The new owner keeps the connected Stripe account (MESITA-7108). */
export async function confirmPaymentAccount(placeId: string): Promise<Result<null>> {
  const r = await efInvoke<Record<string, never>>("business-payment-account-confirm", { place_id: placeId });
  return r.ok ? { ok: true, data: null } : fail(r);
}

/** A one-time link into the place's Stripe dashboard. */
export async function openPaymentDashboard(placeId: string): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url: string }>("business-payment-dashboard-open", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: { url: r.data.url } };
}
