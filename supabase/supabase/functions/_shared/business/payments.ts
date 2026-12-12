// Business › Payments (MESITA-3296): the place's Stripe Connect account and
// its money switches. Account layer only: no charge or voucher sale is
// written anywhere yet (MESITA-3272 holds that for the owner talks, the
// lawyer and the hand pilot).
//
// The posture (Core § 8, gate 2026-08-29): a PLATFORM, not a marketplace. The
// place is the merchant of record, pays Stripe's fees and gets the Express
// dashboard; Stripe bears losses and collects the requirements; Mesita never
// holds the money. Stripe allows Express with the place paying and Stripe
// liable only from API version 2026-06-24.preview (its Dahlia changelog), so
// the account create carries that version, env-overridable. If Stripe still
// refuses the pair, the account is created with no dashboard instead: the
// money posture is the law, the dashboard is a convenience.
//
// Test mode until Pato flips PAYMENTS_STRIPE_MODE (paymentsStripeKey); agents never do.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { moneyState, type MoneyVoucherKey, previewVoucher } from "../wallet/money-state.ts";
import { readMoneyConfig } from "../wallet/money-config.ts";
import { controllerFees } from "../wallet/fee.ts";
import { type CashbackRates, type PreviewOrderKey, readCashbackRatesMany, readPreviewOrder, readVoucherPrices, voucherBonusFrom } from "../wallet/cashback.ts";
import { errorMessage } from "../core/errors.ts";
import { type VoucherBonusBps, voucherBonusBps, voucherBonusCents, voucherPriceCents, vouchersUpToPct } from "../wallet/money.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { roomPause } from "../wallet/credit-room.ts";
import { paymentsLivemode, type StripeCall } from "../integrations/stripe/stripe.ts";

// ── Settings ───────────────────────────────────────────────────────────────

/** The owner's on/off switches, in docs/atlas/place-states.md's order (MESITA-3589).
 *  `pay_cards` is Mesita Payments (MESITA-3396; the key is never renamed:
 *  renaming resets live config). `loyalty_cards` is Loyalty Cards (On only
 *  while a signed Loyalty Cards Agreement exists: SQL refuses otherwise).
 *  `cash_payments` is the owner's Pay Bill switch (MESITA-5605; Business ›
 *  Offers, Visit Checkout): on at every place since MESITA-4752, and Off
 *  refuses a new bill at the place (readPayBillOff, _shared/bills/pay-bill.ts).
 *  The key keeps its old name: renaming resets live config. `prepayments` is Mesita Prepayments
 *  (MESITA-3597): its own On/Off, needing Loyalty Cards (SQL) and a Stripe
 *  Account taking cards (the set EF). The six vouchers are its sub-switches
 *  (which vouchers it sells) and need Loyalty Cards On (SQL refuses
 *  otherwise). */
export const PAYMENT_KEYS = [
  // MESITA-3946: Accept Stripe Payments, over pay_cards and prepayments.
  "stripe_payments",
  "loyalty_cards",
  "cash_payments",
  "pay_cards",
  "prepayments",
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
  // MESITA-6542: Payments › Bids, whether the place takes guest bids
  // (default On). A plain switch: no contract or Stripe gate to turn it On;
  // a bid checks the Stripe account at send and again at Accept.
  "bids",
  // MESITA-5727/5828: "Is this your guest?" is on every checkout; no switch.
] as const;
export type PaymentKey = (typeof PAYMENT_KEYS)[number];

/** The settings that need the place's Stripe account to take cards before
 *  they turn On (MESITA-3599): Mesita Payments,
 *  Mesita Prepayments (MESITA-3597) and its six vouchers. Loyalty Cards and Cash Payments never do. */
export const NEEDS_STRIPE_KEYS = [
  // MESITA-5134: Cashback (loyalty_cards) needs Stripe charging too.
  "loyalty_cards",
  "pay_cards",
  "prepayments",
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
] as const;
export function needsStripe(key: string): boolean {
  return (NEEDS_STRIPE_KEYS as readonly string[]).includes(key);
}

/** THE OFFER SWITCHES (MESITA-5134, Pato's spec change 2026-11-28: "each
 *  offer is its own per-place switch"): Cashback (`loyalty_cards`) and the
 *  four vouchers, each On/Off by itself; the rates are the package's, the
 *  same everywhere. Turning any of them On needs the credits agreement at the
 *  current version and the Stripe account charging, and sets Accept Stripe
 *  Payments. `prepayments` is derived (On while any voucher is), never a key
 *  of its own. */
export const OFFER_SWITCH_KEYS = [
  "loyalty_cards",
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
] as const;
export type OfferSwitchKey = (typeof OFFER_SWITCH_KEYS)[number];
export function isOfferSwitchKey(v: unknown): v is OfferSwitchKey {
  return typeof v === "string" && (OFFER_SWITCH_KEYS as readonly string[]).includes(v);
}
/** The voucher switches that sell; `prepayments` is On exactly while one is.
 *  MESITA-6514: Welcome's switch left the schema (MESITA-6212 took it off
 *  sale), so it is no key, no column read and no offer.
 *  MESITA-6667: Medium is off sale for the MVP, so its stored switch
 *  (voucher_1000, still a column) neither keeps Prepayments on nor counts
 *  as an offer. */
export const SELLING_VOUCHER_KEYS = ["voucher_200", "voucher_5000"] as const;

export function isPaymentKey(v: unknown): v is PaymentKey {
  return typeof v === "string" && (PAYMENT_KEYS as readonly string[]).includes(v);
}

/** MESITA-5557: Mesita's switches above the owner's, columns of the same
 *  row. Never a PAYMENT_KEY: the owner's set door (business-payment-set)
 *  cannot write them; admin-place-offers-set is their one writer. Every
 *  settings read carries them, so moneyState applies them on every surface. */
export const ADMIN_OFF_KEYS = ["admin_vouchers_off", "admin_pay_off"] as const;
export type AdminOffKey = (typeof ADMIN_OFF_KEYS)[number];

/** Every column a settings read selects. */
export const SETTINGS_COLUMNS = [...PAYMENT_KEYS, ...ADMIN_OFF_KEYS].join(", ");

/** The admin pair is optional in the type (a hand-built settings object
 *  need not name it; absent reads not set); settingsFromRow always sets it.
 *  `voucher_welcome` is no column since MESITA-6514: settingsFromRow sets it
 *  false, so every answer that carries settings still names it Off for a
 *  shipped phone build, and moneyState (which lists it as an off-sale
 *  catalog key) reads it. */
export type PaymentSettings = Record<PaymentKey, boolean> & { voucher_welcome: boolean } & Partial<Record<AdminOffKey, boolean>>;

/** No row = everything Off (MESITA-3599, Pato: "neither Mesita Pay nor
 *  Mesita Payments can be enabled without the Stripe Account"): Mesita Payments
 *  is On only when the row says `true`, which the set EF and SQL allow only
 *  once the place's Stripe account takes cards. */
export function settingsFromRow(row: Partial<Record<PaymentKey | AdminOffKey, unknown>> | null): PaymentSettings {
  // MESITA-6514: Welcome's switch is no column; it reads Off everywhere.
  // MESITA-6517: a literal key, not `out.voucher_welcome = …`, so the
  // dropped-column guard (which reads an assigned key as a patch column)
  // can pin the dropped column.
  const out = { voucher_welcome: false } as PaymentSettings;
  for (const k of PAYMENT_KEYS) out[k] = row?.[k] === true;
  // Mesita's switches (MESITA-5557): set only by an explicit true.
  for (const k of ADMIN_OFF_KEYS) out[k] = row?.[k] === true;
  // Accept Stripe Payments defaults On, as its column (MESITA-3946): only an
  // explicit false turns it off. The card switches under it still read Off.
  out.stripe_payments = row?.stripe_payments !== false;
  // Bids default On, as their column (MESITA-6542), on a place's row; no row
  // is everything Off.
  out.bids = row ? row.bids !== false : false;
  return out;
}

export async function readSettings(admin: SupabaseClient, placeId: string): Promise<PaymentSettings> {
  const { data, error } = await admin.from("place_settings").select(SETTINGS_COLUMNS)
    .eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_settings: ${error.message}`);
  return settingsFromRow(data as Partial<Record<PaymentKey, unknown>> | null);
}

/** The place's credits agreement (MESITA-3589), "the Credit Account".
 *  v2, `package-2026-11` (Pato, gate uc2a, MESITA-5134): Mesita sets one
 *  package for every place, within ceilings (each voucher bonus at most
 *  +50 %, cashback at most 10 %, the cashback_defaults CHECKs); a change
 *  applies to vouchers bought after it, never to credit already held.
 *  `draft-2026-11` was v1. v3, `package-2026-12` (MESITA-5409): the
 *  placeholder sentence is gone; the agreement says how credit lines bound
 *  what a place may sell.
 *
 *  MESITA-5709: the text lives in `credit_account_terms`, one row per
 *  version; the current version is the newest row (readCurrentTerms). These
 *  two constants are ONLY the seed's source (migration
 *  20270126090900_credit_account_terms.sql), pinned equal to it by
 *  credit-account-terms.test.ts. No reader compares against them: a new
 *  version is a new row and goes live without a deploy. */
export const LOYALTY_CARDS_TERMS_VERSION = "package-2026-12";
/** The seed text of `package-2026-12`, byte for byte.
 *
 *  MESITA-5895: never edit this text. Places signed its sha256, and
 *  LOYALTY_CARDS_SIGNED_TEXTS shows a signature only the text that hash was
 *  made from. A new agreement is a new version: a new credit_account_terms
 *  row (and version string), with this text left as it is; once a newer
 *  version replaces the current one, add the replaced text to
 *  LOYALTY_CARDS_SIGNED_TEXTS under its sha256 so its signatures still open. */
export const LOYALTY_CARDS_TERMS_TEXT = [
  "Mesita credits agreement (version package-2026-12).",
  "1. Offers. Mesita sets one package of offers for every place on Mesita, within these ceilings: any voucher bonus at most +50%, cashback at most 10%. A change applies to vouchers bought after it, never to credit guests already hold. You turn each offer on or off.",
  "2. Your guests' credit is your debt. Credit guests buy here is owed by your place. You honour it for in-person visits here, at its full value, and it never expires. You pay the bonus in food: guests spend their credit here.",
  "3. Credit lines. You sell credit only up to the total of your approved credit lines. You request a line once your Stripe account takes payments; each line states its own terms and Mesita's fee range, and you sign it when you send it.",
  "4. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.",
  "5. Currency. Your credits run in your place's currency, fixed when you sign.",
  "6. Ending. You can turn offers off at any time. Credit already sold stays owed and honoured.",
].join("\n\n");

/** Every text a place has signed, by the sha256 stored with the signature
 *  (MESITA-5604): the Credit page's "View agreement" shows the text that was
 *  signed, never a newer one. A new version adds its text here and keeps the
 *  old ones; payments.test.ts checks each hash against its text. v1 and v2
 *  are the texts of their commits (14833a8c2^, a4310adf4^), whose hashes
 *  match the stored signatures. */
export const LOYALTY_CARDS_SIGNED_TEXTS: Readonly<Record<string, { version: string; text: string }>> = {
  edb7ba7adc53565fad38ff019b625a733419d3a410f2dcb6ec5d58b41d4ebaec: {
    version: "draft-2026-11",
    text: "The full agreement will be added before launch.",
  },
  "8451cba5116c385a189889f9c6ad3ce563b1e9e891b163096222d4e61d191b2f": {
    version: "package-2026-11",
    text:
      "Mesita sets one package of offers for every place on Mesita, within these ceilings: any voucher bonus at most +50%, cashback at most 10%. A change applies to vouchers bought after it, never to credit guests already hold. You pay the bonus in food: guests spend their credit here. The full agreement will be added before launch.",
  },
  e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b: {
    version: LOYALTY_CARDS_TERMS_VERSION,
    text: LOYALTY_CARDS_TERMS_TEXT,
  },
};

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** The current Credit Account text (MESITA-5709): the newest stored
 *  version. `sha256` is the stored one, which the table checks against
 *  `text`. */
export type CreditAccountTerms = { version: string; text: string; sha256: string };

/** The newest row of credit_account_terms. Throws when the read fails or no
 *  version is stored: a caller never falls back to a text of its own. */
export async function readCurrentTerms(admin: SupabaseClient): Promise<CreditAccountTerms> {
  const { data, error } = await admin.from("credit_account_terms").select("version, text, sha256")
    .order("seq", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`credit_account_terms: ${error.message}`);
  if (!data) throw new Error("credit_account_terms: no version stored");
  return data as CreditAccountTerms;
}

/** `signed`: a live agreement at the CURRENT version (MESITA-5134); a place
 *  signed at an older one reads `signed: false, outdated: true` and must
 *  re-sign before Offers turns on (offers already on stay on). The database
 *  guard accepts any version: the door is the stricter one.
 *  MESITA-5604: `signed_by_email` and `signed_text` are the live signature's
 *  own: its signer and the exact text whose hash it stored, null when no
 *  known text has that hash (the page then shows no text, never another).
 *  `current_version` is the stored current version it was read against.
 *  MESITA-5895: a signature Mesita staff made for the place (signer_role
 *  superadmin) reads `signed_by_mesita` and no email: the page says "by
 *  Mesita", never a staff member's address. */
export type ContractView = {
  signed: boolean;
  outdated: boolean;
  signed_at: string | null;
  terms_version: string | null;
  signed_by_email: string | null;
  signed_by_mesita: boolean;
  signed_text: string | null;
  current_version: string;
};

type ContractRow = {
  signed_at?: string | null;
  terms_version?: string | null;
  signed_by_email?: string | null;
  signer_role?: string | null;
  text_sha256?: string | null;
};

/** The text a signature stored the hash of, when its version agrees: the
 *  stored current version's text when it is that one, else a known older
 *  text. */
export function signedTextOf(
  row: Pick<ContractRow, "terms_version" | "text_sha256"> | null,
  terms?: CreditAccountTerms | null,
): string | null {
  if (!row?.text_sha256) return null;
  if (terms && row.text_sha256 === terms.sha256 && row.terms_version === terms.version) return terms.text;
  const hit = LOYALTY_CARDS_SIGNED_TEXTS[row.text_sha256];
  return hit && hit.version === row.terms_version ? hit.text : null;
}

/** Pure: a live row (or none) as the view, against the current version. */
export function contractViewOf(
  row: ContractRow | null,
  currentVersion: string,
  terms?: CreditAccountTerms | null,
): ContractView {
  const current = !!row && row.terms_version === currentVersion;
  const mesita = row?.signer_role === "superadmin";
  return {
    signed: current,
    outdated: !!row && !current,
    signed_at: row?.signed_at ?? null,
    terms_version: row?.terms_version ?? null,
    signed_by_email: mesita ? null : row?.signed_by_email ?? null,
    signed_by_mesita: mesita,
    signed_text: signedTextOf(row, terms),
    current_version: currentVersion,
  };
}

/** The place's live agreement against the current stored version. Pass
 *  `terms` (or its pending read) when the caller reads it too: one read, one
 *  version. */
export async function readContract(
  admin: SupabaseClient,
  placeId: string,
  terms?: CreditAccountTerms | Promise<CreditAccountTerms>,
): Promise<ContractView> {
  const [current, { data, error }] = await Promise.all([
    terms ?? readCurrentTerms(admin),
    admin.from("loyalty_cards_contracts").select("signed_at, terms_version, signed_by_email, signer_role, text_sha256")
      .eq("place_id", placeId).is("ended_at", null).maybeSingle(),
  ]);
  if (error) throw new Error(`loyalty_cards_contracts: ${error.message}`);
  return contractViewOf(data as ContractRow | null, current.version, current);
}

/** A place's Stripe state for the admin console (MESITA-3395), three values:
 *  `none` (no `place_payment_accounts` row, or only a row from the other
 *  Stripe mode, which this server cannot charge through), `onboarding` (a
 *  row in the server's mode that cannot charge yet, restricted included) and
 *  `charging` (`charges_enabled` in the server's mode). `charging` is the one
 *  rule the voucher sale and the guest Pay mark read (`offerFrom` in
 *  vouchers.ts, chargesEnabledByPlace below), so the admin filter, the
 *  "Stripe" general state and the guest list can never disagree. */
export type StripeState = "none" | "onboarding" | "charging";

export function stripeStateOf(
  row: { charges_enabled?: unknown; livemode?: unknown } | null | undefined,
  livemode: boolean,
): StripeState {
  if (!row || row.livemode !== livemode) return "none";
  return row.charges_enabled === true ? "charging" : "onboarding";
}

/** Every requested place's StripeState, from one read for all the ids, no
 *  chunking: the caller chunks when its page can be large. `null` when the
 *  read fails, so a caller can say "unknown" instead of a false "none". The
 *  row is a snapshot: only Business › Payments refreshes it until the
 *  Connect receiver (MESITA-3305) lands. */
export async function stripeStateByPlace(
  admin: SupabaseClient,
  ids: string[],
  livemode: boolean,
): Promise<Map<string, StripeState> | null> {
  const out = new Map<string, StripeState>();
  if (ids.length === 0) return out;
  const { data, error } = await admin.from("place_payment_accounts").select("place_id, charges_enabled, livemode").in("place_id", ids);
  if (error) {
    console.error(`[payments] accounts read (${ids.length} ids): ${error.message}`);
    return null;
  }
  const rows = new Map<string, { charges_enabled?: unknown; livemode?: unknown }>();
  for (const row of (data ?? []) as { place_id: string; charges_enabled?: unknown; livemode?: unknown }[]) rows.set(row.place_id, row);
  for (const id of ids) out.set(id, stripeStateOf(rows.get(id), livemode));
  return out;
}

/** Which of these places can take payments now (MESITA-3394): the places
 *  stripeStateByPlace reads `charging`. `null` when the read fails. Readers:
 *  the guest list rows (withVouchersUpTo) and the Wallet. */
export async function chargesEnabledByPlace(
  admin: SupabaseClient,
  ids: string[],
  livemode: boolean,
): Promise<Set<string> | null> {
  const states = await stripeStateByPlace(admin, ids, livemode);
  if (!states) return null;
  const out = new Set<string>();
  for (const [id, state] of states) if (state === "charging") out.add(id);
  return out;
}

/** One place's room under its Credits Limit, as place_credit_room_batch
 *  answers it: `limitCents` null = no room at all (fail closed, as
 *  overCreditLimit in vouchers.ts). */
export type CreditRoomRow = { currency: string; outstandingCents: number; limitCents: number | null };

/** Every requested place's Credits Limit room, in one call
 *  (place_credit_room_batch, MESITA-5303): the batched twin of
 *  readCreditRoom (_shared/wallet/vouchers.ts), which reads one place with two
 *  RPCs (place_credit_limit, wallet_place_outstanding) — too many for a
 *  page of up to ID_CHUNK rows. `null` when the read fails, so a caller
 *  reads every place's room as absent (vouchersFitRoom then reads "room
 *  enough", the same as a single-place failure does). */
export async function creditRoomByPlace(
  admin: SupabaseClient,
  ids: string[],
  livemode: boolean,
): Promise<Map<string, CreditRoomRow> | null> {
  const out = new Map<string, CreditRoomRow>();
  if (ids.length === 0) return out;
  try {
    const { data, error } = await admin.rpc("place_credit_room_batch", { p_place_ids: ids, p_livemode: livemode });
    if (error) {
      console.error(`[payments] credit_room_read_failed (${ids.length} ids): ${error.message}`);
      return null;
    }
    for (const row of (data ?? []) as { place_id: string; currency: string; outstanding_cents: number; limit_cents: number | null }[]) {
      out.set(row.place_id, { currency: row.currency, outstandingCents: Number(row.outstanding_cents), limitCents: row.limit_cents === null ? null : Number(row.limit_cents) });
    }
    return out;
  } catch (err) {
    console.error(`[payments] credit_room_read_failed (${ids.length} ids): ${errorMessage(err)}`);
    return null;
  }
}

/** Would this place's cheapest voucher on sale still fit under its Credits
 *  Limit room? The offer read's own rule, roomPause (_shared/wallet/credit-room.ts,
 *  what vouchersOnSale asks; same cost overCreditLimit counts: price + bonus):
 *  a place with no live credit line (MESITA-5744) or its credit used up does
 *  not. `room` absent reads as room enough, same as a failed single-place
 *  read (readCreditRoom). */
export function vouchersFitRoom(
  room: CreditRoomRow | undefined,
  sell: readonly MoneyVoucherKey[],
  bonus?: VoucherBonusBps | null,
): boolean {
  if (!room) return true;
  const credits = sell.map((k) => (voucherPriceCents(k, room.currency, bonus?.prices) ?? 0) + voucherBonusCents(k, room.currency, bonus));
  return roomPause(room, credits.length ? Math.min(...credits) : 0) === null;
}

/** THE OFFER BUTTON'S SLIDES (MESITA-3467, Pato: "a carousel of offers ...
 *  whatever offers the place is offering"): the vouchers the place sells
 *  now, in moneyState's words. */
/** MESITA-4702: cashback_pct is the place's highest cashback line where
 *  Loyalty Cards is On (null = none earned); cashback_flat says every line
 *  is that rate. The carousel's green "Pay · Up to N% Cashback" slide. */
/** ONE LINE SINCE MESITA-5124: cashback_pct and returning_pct are the place's
 *  one Cashback rate (null = none), cashback_flat is true wherever there is
 *  one, and welcome_pct is always null (MESITA-5072); the three are kept for
 *  older guest apps. The VIP two left with VIP (MESITA-5455). */
export type ListRowOffers = {
  sell: MoneyVoucherKey[];
  cashback_pct: number | null;
  cashback_flat: boolean;
  welcome_pct: number | null;
  returning_pct: number | null;
  /** MESITA-4764: each voucher sold here and its bonus in whole percent (the
   *  package's: Small 10, Big 20 since MESITA-6667). */
  voucher_pct: Partial<Record<MoneyVoucherKey, number>>;
  /** MESITA-6779: what each voucher sold here costs, in the place's currency.
   *  Absent when the stored prices or the place's currency were not read: the
   *  row then prints the bonus alone, never a guessed price. */
  voucher_cents?: Partial<Record<MoneyVoucherKey, number>>;
  /** MESITA-5158: Admin › Offers' preview order, for the client's
   *  previewVoucherOf (after Welcome takes Small's place). Absent: fixed. */
  preview_order?: PreviewOrderKey[];
};
/** A row with nothing on offer. */
export const NO_LIST_ROW_OFFERS: ListRowOffers = { sell: [], cashback_pct: 0, cashback_flat: false, welcome_pct: null, returning_pct: null, voucher_pct: {} };

/** A place's visit lines as list rows read them (MESITA-4702, MESITA-4766).
 *  MESITA-5145: Cashback is off in the MVP, so no row offers it: cashback_pct
 *  is 0 and every line null whatever the rates (the fields stay for older
 *  app builds; a later cleanup drops them). */
export function cashbackOffer(_r?: CashbackRates | undefined | null): Pick<ListRowOffers, "cashback_pct" | "cashback_flat" | "welcome_pct" | "returning_pct"> {
  return {
    cashback_pct: 0,
    cashback_flat: false,
    welcome_pct: null,
    returning_pct: null,
  };
}

/** THE HOME TILE'S VOUCHER LINE (MESITA-3312, Pato: "if the place offers
 *  voucher, draw the ... voucher icon at the bottom of the buttons") AND
 *  THE MESITA PAY MARK (MESITA-3321, Pato: "if the product is mesita pay
 *  ... put an extra icon in green"): on each row of a page,
 *  `vouchers_up_to_pct`, the best bonus among the vouchers moneyState says
 *  the place sells now, or null, `mesita_pay`, moneyState's mark
 *  (MESITA-3408), and `offers`, the offer button's slides (MESITA-3467). Batched reads for the whole page (the switches, the
 *  accounts by id and, MESITA-5303, the Credits Limit room by id), never one
 *  per tile; a failed settings read reads as no row (nothing for sale; the
 *  mark follows the account), is logged, and the page still answers. */
export async function withVouchersUpTo<T extends { id: string }>(
  admin: SupabaseClient | null,
  places: T[],
): Promise<ListRow<T>[]> {
  // The account read is one URL. The wallet list is the whole catalog
  // (MESITA-4986), so a long page is read a chunk at a time.
  if (places.length > ID_CHUNK) {
    const out: ListRow<T>[] = [];
    for (const some of chunked(places, ID_CHUNK)) out.push(...await withVouchersUpTo(admin, some));
    return out;
  }
  const ids = places.map((p) => p.id);
  if (ids.length === 0) return [];
  // No admin client (a run with no service key): nothing for sale, no line.
  if (!admin) return places.map((p) => ({ ...p, vouchers_up_to_pct: null, mesita_pay: false, vouchers_on_sale: false, preview_voucher: null, offers: NO_LIST_ROW_OFFERS }));
  // One list page of ids, so no chunking. The account read is the shared
  // in-mode rule (MESITA-3394); a failed read reads as no Pay, as before.
  // BUYING PAUSED SELLS NOTHING (autoplan eng E3, MESITA-4207): the admin
  // console's kill switch empties every row's offers, as offerFrom does.
  const [settingsRes, charging, config, previewOrder, room, rates, prices] = await Promise.all([
    admin.from("place_settings").select(`place_id, ${SETTINGS_COLUMNS}`).in("place_id", ids),
    chargesEnabledByPlace(admin, ids, paymentsLivemode()),
    readMoneyConfig(admin),
    // Never throws: a failed read is the fixed order (MESITA-5158).
    readPreviewOrder(admin),
    // MESITA-5303: every row's Credits Limit room, one call for the whole
    // page (place_credit_room_batch), not the Offers page's two RPCs per
    // place. A failed read (null) reads as room enough below, same as the
    // single-place path on its own read failure.
    creditRoomByPlace(admin, ids, paymentsLivemode()),
    // MESITA-4702: the visit lines of every place, shown only where credit
    // can be born. A failed read shows no visit slide rather than a wrong
    // rate. Read beside the rest (MESITA-5504; it waited for them).
    readCashbackRatesMany(admin, ids).catch((err) => {
      console.error("[payments] cashback_read_failed", errorMessage(err));
      return new Map<string, CashbackRates>();
    }),
    // MESITA-5551: the stored prices, for the room check and (MESITA-6779)
    // the price a Buy Credits row prints. A failed read checks the room at the
    // code's prices and prints none, rather than fail the page; the buy door
    // reads them again and refuses.
    readVoucherPrices(admin).catch((err) => {
      console.error("[payments] voucher_prices_read_failed", errorMessage(err));
      return null;
    }),
  ]);
  if (settingsRes.error) {
    console.error("[payments] settings_read_failed", JSON.stringify({ code: settingsRes.error.code, message: settingsRes.error.message, places: ids.length }));
  }
  // via unknown: a template-string select widens `data` to supabase-js's
  // GenericStringError union, as in get-place.
  const settingRows = (settingsRes.error ? [] : settingsRes.data ?? []) as unknown as ({ place_id: string } & Partial<Record<PaymentKey, unknown>>)[];
  const settings = new Map<string, PaymentSettings>();
  for (const row of settingRows) settings.set(row.place_id, settingsFromRow(row));
  const charges = charging ?? new Set<string>();
  return places.map((p) => {
    const money = listRowMoney(settings.get(p.id), charges.has(p.id));
    const sell = config.buying_paused ? [] : money.sell;
    const all = rates.get(p.id);
    // MESITA-5134: Cashback is its own switch (loyalty_cards); a voucher's
    // bonus is the package's wherever that voucher sells.
    const credits = settings.get(p.id)?.loyalty_cards === true;
    const cashback = cashbackOffer(credits ? all : undefined);
    const bonus = voucherBonusFrom(all, prices);
    // ONE ROUNDED PERCENT (MESITA-6146): the place screen's row rounds a catalog
    // line's bonus over its price, so a floor here read 12% on Home where the
    // place screen read 13% for 12.5%. Both round.
    const voucher_pct = Object.fromEntries(sell.map((k) => [k, Math.round(voucherBonusBps(k, bonus) / 100)]));
    const currency = room?.get(p.id)?.currency;
    const cents = prices && currency
      ? sell.flatMap((k) => {
        const price = voucherPriceCents(k, currency, prices);
        return price ? [[k, price] as const] : [];
      })
      : [];
    const voucher_cents = cents.length > 0 ? { voucher_cents: Object.fromEntries(cents) as ListRowOffers["voucher_cents"] } : {};
    return {
      ...p,
      vouchers_up_to_pct: vouchersUpToPct(sell, bonus),
      mesita_pay: money.mesita_pay,
      // MESITA-5134/5303: the one Prepay flag (a voucher switched on, Stripe
      // charging, not paused, and — since MESITA-5303 — the cheapest voucher
      // on sale still fits the place's Credits Limit room, the same gate
      // the Offers page reads (vouchersOnSale in _shared/wallet/vouchers.ts), from
      // the one batched room read above rather than one RPC pair per row.
      vouchers_on_sale: !config.buying_paused && money.vouchers_on_sale && vouchersFitRoom(room?.get(p.id), sell, bonus),
      preview_voucher: config.buying_paused ? null : previewVoucher(sell),
      offers: { sell, ...cashback, voucher_pct, ...voucher_cents, preview_order: previewOrder },
    };
  });
}

/** A list row with its money fields (withVouchersUpTo). */
export type ListRow<T> = T & {
  vouchers_up_to_pct: number | null;
  mesita_pay: boolean;
  vouchers_on_sale: boolean;
  /** The one voucher a preview shows (PREVIEW_ORDER's first on sale), or null. */
  preview_voucher: MoneyVoucherKey | null;
  offers: ListRowOffers;
};

/** One list row's money, pure: what sells and whether the mark shows. A
 *  place with no settings row reads as `settingsFromRow(null)`. */
export function listRowMoney(
  settings: PaymentSettings | undefined,
  charges: boolean,
): { sell: MoneyVoucherKey[]; mesita_pay: boolean; vouchers_on_sale: boolean } {
  const state = moneyState(settings ?? settingsFromRow(null), charges ? { charges_enabled: true } : null, null);
  return { sell: state.sell, mesita_pay: state.mesita_pay, vouchers_on_sale: state.vouchers_on_sale };
}

// ── The account ────────────────────────────────────────────────────────────

/** The controller Stripe keeps on the account for good. Frozen by payments.test.ts. */
export const CONNECT_CONTROLLER = {
  stripe_dashboard: { type: "express" },
  // MESITA-5548: who pays Stripe is fee.ts's. Today's accounts: the place
  // (false). The Mexican platform's accounts (MESITA-5077) take
  // controllerFees(true).
  fees: controllerFees(false),
  losses: { payments: "stripe" },
  requirement_collection: "stripe",
} as const;

/** The same posture with no dashboard: Stripe's GA pair when the preview
 *  version above is refused. */
export const CONNECT_CONTROLLER_NO_DASHBOARD = { ...CONNECT_CONTROLLER, stripe_dashboard: { type: "none" } } as const;

export const CONNECT_CAPABILITIES = { card_payments: { requested: true }, transfers: { requested: true } } as const;

/** The first API version that takes Express + fees.payer=account + losses.payments=stripe. */
export const CONNECT_API_VERSION = "2026-06-24.preview";

export function connectApiVersion(read: (name: string) => string | undefined = (n) => Deno.env.get(n)): string {
  const override = (read("STRIPE_CONNECT_API_VERSION") ?? "").trim();
  return override || CONNECT_API_VERSION;
}

/** Stripe's refusal of the Express pair reads like this; anything else is not retried. */
export function isDashboardPairRefusal(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes("stripe_dashboard") || m.includes("liable") || m.includes("collect fees");
}

/** Where a place's Stripe account can live: Mexico, the US and Canada
 *  (MESITA-3943, the launch countries). Anywhere else a place runs Loyalty
 *  Cards and cash, never cards. */
export const CONNECT_COUNTRIES = ["MX", "US", "CA"] as const;
export type ConnectCountry = (typeof CONNECT_COUNTRIES)[number];
export function isConnectCountry(v: unknown): v is ConnectCountry {
  return typeof v === "string" && (CONNECT_COUNTRIES as readonly string[]).includes(v);
}

export type AccountRow = {
  place_id: string;
  stripe_account_id: string;
  livemode: boolean;
  account_country: string | null;
  charges_enabled: boolean;
  details_submitted: boolean;
  payouts_enabled: boolean;
  requirements_due: string[];
  disabled_reason: string | null;
};

export const ACCOUNT_COLUMNS =
  "place_id, stripe_account_id, livemode, account_country, charges_enabled, details_submitted, payouts_enabled, requirements_due, disabled_reason";

/** What Stripe's Account object says, as the row stores it. */
export function snapshotFromStripe(account: Record<string, unknown>, livemode: boolean): Omit<AccountRow, "place_id" | "stripe_account_id"> {
  const req = (account.requirements ?? {}) as { currently_due?: unknown; disabled_reason?: unknown };
  return {
    livemode,
    account_country: typeof account.country === "string" ? account.country : null,
    charges_enabled: account.charges_enabled === true,
    details_submitted: account.details_submitted === true,
    payouts_enabled: account.payouts_enabled === true,
    requirements_due: Array.isArray(req.currently_due) ? req.currently_due.filter((r): r is string => typeof r === "string") : [],
    disabled_reason: typeof req.disabled_reason === "string" ? req.disabled_reason : null,
  };
}

/** The one word the page shows for the account. */
export type AccountState = "none" | "onboarding" | "ready" | "restricted";

export function accountState(row: Pick<AccountRow, "charges_enabled" | "details_submitted" | "disabled_reason"> | null): AccountState {
  if (!row) return "none";
  if (row.charges_enabled) return "ready";
  if (row.details_submitted || row.disabled_reason) return "restricted";
  return "onboarding";
}

/** Place Stripe, the seven values of docs/atlas/place-states.md (MESITA-3589), from the row
 *  alone: None · Onboarding · In review · Connected · Action needed ·
 *  Payouts paused · Restricted. Cards work in connected, action_needed and
 *  payouts_paused. */
export type StripeStage = "none" | "onboarding" | "in_review" | "connected" | "action_needed" | "payouts_paused" | "restricted";

export function stripeStage(
  row: Pick<AccountRow, "charges_enabled" | "details_submitted" | "disabled_reason" | "payouts_enabled" | "requirements_due"> | null,
): StripeStage {
  if (!row) return "none";
  if (!row.charges_enabled) {
    if (!row.details_submitted) return "onboarding";
    // Stripe is still checking what the owner sent: nothing to do but wait.
    const r = row.disabled_reason;
    if (!r || r === "requirements.pending_verification" || r === "under_review") return "in_review";
    return "restricted";
  }
  if (!row.payouts_enabled) return "payouts_paused";
  if ((row.requirements_due ?? []).length > 0) return "action_needed";
  return "connected";
}

/** What the page gets: never the account id, never Stripe's own words.
 *  An account from the other Stripe mode (a test account once payments run
 *  live) cannot take a payment, and onboarding replaces it: the page reads it
 *  as none, with `other_mode` so the owner is told why (MESITA-6246). */
export function accountView(stored: AccountRow | null, livemode: boolean) {
  const other_mode = stored !== null && stored.livemode !== livemode;
  const row = other_mode ? null : stored;
  return {
    other_mode,
    state: accountState(row),
    stage: stripeStage(row),
    livemode: row?.livemode ?? false,
    country: row?.account_country ?? null,
    charges_enabled: row?.charges_enabled ?? false,
    payouts_enabled: row?.payouts_enabled ?? false,
    details_submitted: row?.details_submitted ?? false,
    requirements_due: row?.requirements_due.length ?? 0,
  };
}
export type AccountView = ReturnType<typeof accountView>;

export async function readAccount(admin: SupabaseClient, placeId: string): Promise<AccountRow | null> {
  const { data, error } = await admin.from("place_payment_accounts").select(ACCOUNT_COLUMNS).eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_payment_accounts: ${error.message}`);
  return (data as AccountRow | null) ?? null;
}

/** Re-reads the account from Stripe and stores what it says. A row from the
 *  other universe (the key flipped) is left as it is and reported as it was. */
export async function refreshAccount(admin: SupabaseClient, stripe: StripeCall, row: AccountRow, livemode: boolean): Promise<AccountRow> {
  if (row.livemode !== livemode) return row;
  const account = await stripe("GET", `accounts/${row.stripe_account_id}`);
  const snapshot = snapshotFromStripe(account, livemode);
  const { error } = await admin.from("place_payment_accounts").update(snapshot).eq("place_id", row.place_id);
  if (error) throw new Error(`place_payment_accounts: ${error.message}`);
  return { ...row, ...snapshot };
}

/** Writes these columns on the account Stripe knows by this id (the Connect
 *  receiver's snapshot, pm-domains' wallet stamps). */
export async function updateAccountByStripeId(admin: SupabaseClient, accountId: string, patch: Record<string, unknown>) {
  return await admin.from("place_payment_accounts").update(patch).eq("stripe_account_id", accountId);
}

/** Stores a place's newly created Connect account and answers the row. */
export async function upsertAccount(admin: SupabaseClient, row: Record<string, unknown>) {
  return await admin.from("place_payment_accounts").upsert(row).select(ACCOUNT_COLUMNS).single();
}

/** How long a live (charging) snapshot is trusted without asking Stripe
 *  again (MESITA-5466). */
export const FRESH_SNAPSHOT_MS = 5 * 60_000;

/** A stored row worth answering without a Stripe GET: it charges in this
 *  server's mode and was written under five minutes ago. Any other state
 *  (onboarding, restricted, the other universe) is always re-read, so an owner
 *  back from onboarding sees Stripe's answer at once. `updated_at` is a proxy
 *  for the last sync: the onboarding upsert and pm-domains also move it, which
 *  can make a stale live row look fresh for at most five minutes. The row is
 *  only as fresh as the last Credit/Offers open anyway until the Connect
 *  receiver (MESITA-3305) lands. Pure. */
export function isFreshSnapshot(
  row: { charges_enabled?: unknown; livemode?: unknown; updated_at?: unknown } | null | undefined,
  livemode: boolean,
  now: number = Date.now(),
): boolean {
  if (stripeStateOf(row, livemode) !== "charging") return false;
  const at = typeof row?.updated_at === "string" ? Date.parse(row.updated_at) : NaN;
  if (!Number.isFinite(at)) return false;
  const age = now - at;
  return age >= 0 && age < FRESH_SNAPSHOT_MS;
}

/** The account as Business › Payments and Credit show it (MESITA-5466): the
 *  stored row, re-read from Stripe unless it is a fresh live snapshot. A
 *  failed DB read rejects (the caller's 500); a failed Stripe call answers the
 *  stored row, as before. */
export async function accountForRead(
  admin: SupabaseClient,
  placeId: string,
  stripe: StripeCall | null,
  livemode: boolean,
  onRefreshError: (err: unknown) => void = () => {},
  now: number = Date.now(),
): Promise<AccountRow | null> {
  const { data, error } = await admin.from("place_payment_accounts").select(`${ACCOUNT_COLUMNS}, updated_at`).eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_payment_accounts: ${error.message}`);
  if (!data) return null;
  const { updated_at, ...row } = data as AccountRow & { updated_at?: unknown };
  if (!stripe || isFreshSnapshot({ ...row, updated_at }, livemode, now)) return row as AccountRow;
  try {
    return await refreshAccount(admin, stripe, row as AccountRow, livemode);
  } catch (err) {
    onRefreshError(err);
    return row as AccountRow;
  }
}

/** What the hosted onboarding is told before the owner types anything. */
export function accountCreateParams(args: { placeId: string; country: ConnectCountry; name: string | null; website: string | null; email: string | null }) {
  const profile: Record<string, unknown> = { mcc: "5812" };
  if (args.name) profile.name = args.name.slice(0, 100);
  if (args.website && /^https:\/\//i.test(args.website)) profile.url = args.website;
  return {
    country: args.country,
    capabilities: CONNECT_CAPABILITIES,
    business_profile: profile,
    ...(args.email ? { email: args.email } : {}),
    metadata: { place_id: args.placeId },
  };
}
