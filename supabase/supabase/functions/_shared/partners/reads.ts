// What a referrer reads about their own code and money (MESITA-5743,
// MESITA-7132).
//
//   readPartnerCodes / partnerCodeView / readPartnerCodeView
//                       the live code with its expiry, or else the last one
//                       with why it ended (expired, deactivated); a code in
//                       its renewal grace that renews reads live
//                       (MESITA-5934)
//   answerPartnerGet    consumer-partner-get: whether the guest is in
//                       Referrals, their code, whether bank payouts are
//                       open, whether Stripe can pay them, and their money by
//                       state (commission-ledger.ts), and what a code earns
//                       today (earnsToday, MESITA-7142)
//   listPartnerPurchases
//                       consumer-partner-purchases-list: one line per
//                       purchase that used their code, newest first: what was
//                       bought, the place's public name, what was paid, what
//                       they keep of the commission and where it stands
//   listPartnerPayouts  consumer-partner-payouts-list: what Mesita sent to
//                       their bank account, newest first
//
// Only the caller's own partner row is ever read. No payer name and no place
// owner data leave here; the place's public name is the one place field.
// Every amount is in integer minor units with its currency.
//
// Commissions are read in the Stripe mode the buyers pay in (STRIPE_MODE),
// and the bank account and the payouts in that same mode. Bank payouts are
// open only when they run in it too, so test money and live money never meet.
//
// Everything here is behind genesis_partners: off, 404 not_available before
// any read of partners. Nothing here calls Stripe.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { readAllPages } from "../admin/people.ts";
import { readPlaces } from "../places/place-read.ts";
import { boostLivemode, paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { PLATFORM_PRICE_CURRENCY, type PlatformPrices, readPlatformPrices } from "../pricing/platform-prices.ts";
import {
  asRenewed,
  partnerCodeOf,
  type PartnerCodeStatus,
  partnerCodeStatus,
  type PartnerPurchaseKind,
  readRenewingCodes,
} from "./admin.ts";
import { partnerDiscountCents } from "./code.ts";
import { type CommissionStanding, type CommissionState, readReferralBook } from "./commission-ledger.ts";
import { commissionCents } from "./commission-rules.ts";

// ── The partner row ────────────────────────────────────────────────────────

export type PartnerRow = {
  id: string;
  consumer_id: string | null;
  deactivated_at: string | null;
};

const PARTNER_COLUMNS = "id, consumer_id, deactivated_at";

/** The guest's partner row, or null. Throws on a failed read. */
export async function readPartner(
  admin: SupabaseClient,
  consumerId: string,
): Promise<PartnerRow | null> {
  const { data, error } = await admin.from("partners").select(PARTNER_COLUMNS)
    .eq("consumer_id", consumerId).maybeSingle();
  if (error) throw new Error(`partners: ${error.message}`);
  return (data as PartnerRow | null) ?? null;
}

/** Every partner function's answer while genesis_partners is off. */
export function partnersNotAvailable(): Response {
  return json({
    ok: false,
    code: "not_available",
    error: "Referrals isn't available yet",
  }, 404);
}

// ── The code ───────────────────────────────────────────────────────────────

type PartnerCodeRow = {
  code: string;
  created_at: string;
  expires_at: string;
  deactivated_at: string | null;
};

/** What the partner reads about their code. ended_at is when a code that
 *  does not work stopped working (its deactivation or its expiry). */
export type PartnerCodeView = {
  code: string;
  status: PartnerCodeStatus;
  created_at: string;
  expires_at: string;
  ended_at: string | null;
};

/** Every code of one partner, newest first. Throws on a failed read. */
async function readPartnerCodes(
  admin: SupabaseClient,
  partnerId: string,
): Promise<PartnerCodeRow[]> {
  const { data, error } = await admin
    .from("partner_codes")
    .select("code, created_at, expires_at, deactivated_at")
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`partner_codes: ${error.message}`);
  return ((data ?? []) as PartnerCodeRow[]).slice().sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  );
}

/** The live code, or else the newest one with why it ended; null when the
 *  partner never had one. `partnerLeftAt`: the partner's own deactivated_at;
 *  a partner who left has no live code (the check refuses it), so their
 *  code reads deactivated from the earlier of the two ends. `renewing`: the
 *  codes in their grace that renew at the next roll (admin.ts
 *  readRenewingCodes, MESITA-5934); such a code reads active with the date
 *  the roll will write, never expired. Pure. */
export function partnerCodeView(
  rows: PartnerCodeRow[],
  now: number,
  partnerLeftAt: string | null = null,
  renewing: ReadonlySet<string> = new Set(),
): PartnerCodeView | null {
  const sorted = [...rows].sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  );
  const seen = sorted.map((r) =>
    asRenewed(partnerCodeOf(r, partnerLeftAt), renewing)
  );
  const live = seen.find((r) => partnerCodeStatus(r, now) === "active");
  const row = live ?? seen[0];
  if (!row) return null;
  const status = partnerCodeStatus(row, now);
  return {
    code: row.code,
    status,
    created_at: row.created_at,
    expires_at: row.expires_at,
    ended_at: status === "deactivated"
      ? row.deactivated_at
      : status === "expired"
      ? row.expires_at
      : null,
  };
}

/** Reads one partner's codes and answers partnerCodeView, a code in its
 *  grace that renews reading live. Throws on a failed read. */
export async function readPartnerCodeView(
  admin: SupabaseClient,
  partnerId: string,
  now: number,
  partnerLeftAt: string | null = null,
): Promise<PartnerCodeView | null> {
  const rows = await readPartnerCodes(admin, partnerId);
  const renewing = partnerLeftAt
    ? new Set<string>()
    : await readRenewingCodes(admin, rows, now);
  return partnerCodeView(rows, now, partnerLeftAt, renewing);
}

// ── The purchases ──────────────────────────────────────────────────────────

/** What a purchase was, in the console's words: creating a place (with a
 *  plan's year or not), a new Premier year (`pro`; `max` only on an old Max
 *  year), an upgrade to Max (old rows only: Max is not sold), or a renewal. */
type PartnerBought =
  | "place_create"
  | "pro"
  | "max"
  | "upgrade"
  | "renewal";
type PartnerPlan = "pro" | "max";

export type PartnerPurchase = {
  id: string;
  created_at: string;
  code: string;
  bought: PartnerBought;
  /** The plan bought with it: the bundle with a place creation, the plan of
   *  a new year, an upgrade (always max) or a renewal; null for a place
   *  bought alone or a purchase that cannot be read. */
  plan: PartnerPlan | null;
  /** The place's public name; null when it cannot be read. */
  place_name: string | null;
  amount_paid_cents: number;
  /** What the person keeps of this commission: what was earned less what a
   *  refund or a lost dispute took back. */
  commission_cents: number;
  /** What a refund or a lost dispute took back of it; 0 when nothing was. */
  taken_back_cents: number;
  currency: string;
  state: CommissionState;
  /** When the payout that paid it reached the bank. */
  paid_at: string | null;
  /** The word the apps before MESITA-7132 read. */
  status: "pending" | "transferred" | "void";
};

type CommissionRow = {
  id: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  purchase_id: string;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  created_at: string;
  taken_back_cents: number;
};

const COMMISSION_COLUMNS =
  "id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, created_at, taken_back_cents";

type PremierPurchaseRow = {
  id: string;
  place_id: string | null;
  tier: number;
  kind: string | null;
};
type PlaceCreationRow = {
  id: string;
  place_id: string | null;
  name: string | null;
  plan_tier: number | null;
};

const planOf = (
  tier: number | null | undefined,
): PartnerPlan | null => (tier === 2 ? "max" : tier === 1 ? "pro" : null);

/** What one commission's purchase was. Pure. */
export function boughtOf(
  row: { purchase_kind: PartnerPurchaseKind },
  premier: PremierPurchaseRow | undefined,
  creation: PlaceCreationRow | undefined,
): { bought: PartnerBought; plan: PartnerPlan | null } {
  if (row.purchase_kind === "place_create") {
    return { bought: "place_create", plan: planOf(creation?.plan_tier) };
  }
  const plan = planOf(premier?.tier);
  if (premier?.kind === "upgrade") return { bought: "upgrade", plan: "max" };
  if (premier?.kind === "renew") return { bought: "renewal", plan };
  return { bought: plan === "max" ? "max" : "pro", plan };
}

type Page<T> = PromiseLike<
  { data: T[] | null; error: { message: string } | null }
>;

/** The partner's commissions in this Stripe mode, newest first. */
async function readCommissions(
  admin: SupabaseClient,
  partnerId: string,
  livemode: boolean,
): Promise<CommissionRow[]> {
  const rows = await readAllPages<CommissionRow>((from, to) =>
    admin.from("partner_commissions")
      .select(COMMISSION_COLUMNS)
      .eq("partner_id", partnerId)
      .eq("livemode", livemode)
      .order("created_at", { ascending: false }).order("id").range(
        from,
        to,
      ) as unknown as Page<CommissionRow>
  );
  return rows.slice().sort((a, b) =>
    b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)
  );
}

async function readByIds<T extends { id: string }>(
  admin: SupabaseClient,
  table: string,
  columns: string,
  ids: string[],
): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  for (const chunk of chunked([...new Set(ids)], ID_CHUNK)) {
    const { data, error } = await admin.from(table).select(columns).in(
      "id",
      chunk,
    );
    if (error) throw new Error(`${table}: ${error.message}`);
    for (const r of (data ?? []) as unknown as T[]) out.set(r.id, r);
  }
  return out;
}

async function readPlaceNames(
  admin: SupabaseClient,
  ids: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const chunk of chunked([...new Set(ids)], ID_CHUNK)) {
    const { data, error } = await readPlaces(admin, "id, name").in("id", chunk);
    if (error) throw new Error(`places: ${error.message}`);
    for (
      const r of (data ?? []) as Array<{ id: string; name: string | null }>
    ) if (r.name) out.set(r.id, r.name);
  }
  return out;
}

/** Folds the commissions and their purchases into the list. Pure. */
export function foldPurchases(
  rows: CommissionRow[],
  premier: Map<string, PremierPurchaseRow>,
  creations: Map<string, PlaceCreationRow>,
  placeNames: Map<string, string>,
  standings: ReadonlyMap<string, CommissionStanding>,
): PartnerPurchase[] {
  return rows.map((r) => {
    const p = r.purchase_kind === "premier"
      ? premier.get(r.purchase_id)
      : undefined;
    const c = r.purchase_kind === "place_create"
      ? creations.get(r.purchase_id)
      : undefined;
    const placeId = p?.place_id ?? c?.place_id ?? null;
    const place_name = (placeId ? placeNames.get(placeId) : undefined) ??
      c?.name ?? null;
    const standing = standings.get(r.id);
    const state = standing?.state ?? "void";
    return {
      id: r.id,
      created_at: r.created_at,
      code: r.code,
      ...boughtOf(r, p, c),
      place_name,
      amount_paid_cents: r.amount_paid_cents,
      commission_cents: r.commission_cents - r.taken_back_cents,
      taken_back_cents: r.taken_back_cents,
      currency: r.currency,
      state,
      paid_at: standing?.paid_at ?? null,
      status: state === "void" ? "void" : state === "paid" ? "transferred" : "pending",
    };
  });
}

export type PartnerReadDeps = {
  admin: SupabaseClient;
  /** The Stripe mode the buyers pay in: commissions, bank account and
   *  payouts of the other mode are not read. */
  livemode: boolean;
  /** The Stripe mode payouts run in (PAYMENTS_STRIPE_MODE). */
  payoutsLivemode: boolean;
};

export const partnerReadDeps = (admin: SupabaseClient): PartnerReadDeps => ({
  admin,
  livemode: boostLivemode(),
  payoutsLivemode: paymentsLivemode(),
});

/** What a code earns on each thing a place can buy with it, worked out from
 *  the live prices: what the place pays after the discount, and the
 *  referrer's part of it (MESITA-7142). Premier's price holds the add. Pure. */
export function earnsToday(prices: PlatformPrices) {
  const line = (bought: "place_create" | "pro", listCents: number) => {
    const pays_cents = listCents - partnerDiscountCents(listCents);
    return { bought, pays_cents, earns_cents: commissionCents(pays_cents), currency: PLATFORM_PRICE_CURRENCY };
  };
  return [line("place_create", prices.place_create_cents.default), line("pro", prices.premier_pro_cents.default)];
}

/** consumer-partner-get's whole reply, after its door.
 *
 *  partner is true while the guest is in the program; deactivated is true
 *  when they were in it and left (or were removed). partner_code is the live
 *  code, or else the last one with why it ended; null when there never was
 *  one. payouts_open: a person can add a bank account and be paid now; false,
 *  what they earn is kept. bank_added: they added one; bank_ready: Stripe can
 *  pay it. totals: one entry per currency.
 *
 *  200 { ok: true, test_mode, partner, deactivated, partner_code,
 *        payouts_open, bank_added, bank_ready, totals: CommissionTotals[] }
 *  404 not_available   genesis_partners off
 *  500                 a read failed */
export async function answerPartnerGet(deps: PartnerReadDeps, user: AuthedUser, now: number = Date.now()): Promise<Response> {
  const { admin, livemode } = deps;
  if (!(await flagOn(admin, "genesis_partners"))) return partnersNotAvailable();
  try {
    const partner = await readPartner(admin, user.id);
    const [payoutsOn, { prices }, code, book] = await Promise.all([
      flagOn(admin, "global_payouts"),
      readPlatformPrices(admin),
      partner ? readPartnerCodeView(admin, partner.id, now, partner.deactivated_at) : null,
      partner ? readReferralBook(admin, [partner], livemode, now) : null,
    ]);
    return json({
      ok: true,
      test_mode: !livemode,
      partner: !!partner && !partner.deactivated_at,
      deactivated: !!partner?.deactivated_at,
      partner_code: code,
      payouts_open: payoutsOn && deps.payoutsLivemode === livemode,
      bank_added: !!partner && !!book?.bankAdded.has(partner.id),
      bank_ready: !!partner && !!book?.bankReady.has(partner.id),
      totals: partner ? book?.totals.get(partner.id) ?? [] : [],
      earns: earnsToday(prices),
    });
  } catch (err) {
    console.error(`[consumer-partner-get] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "Referrals could not be read" }, 500);
  }
}

/** The door both lists share: the flag, then the caller's partner row.
 *  A partner who left the program still reads their history. */
async function partnerOrRefusal(
  admin: SupabaseClient,
  user: AuthedUser,
  fn: string,
): Promise<PartnerRow | Response> {
  if (!(await flagOn(admin, "genesis_partners"))) return partnersNotAvailable();
  let partner: PartnerRow | null;
  try {
    partner = await readPartner(admin, user.id);
  } catch (err) {
    console.error(`[${fn}] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "Referrals could not be read" }, 500);
  }
  if (!partner) return notPartner();
  return partner;
}

function notPartner(): Response {
  return json({
    ok: false,
    code: "not_partner",
    error: "Make your code first to join Referrals",
  }, 403);
}

/** consumer-partner-purchases-list's whole reply, after its door.
 *  200 { ok: true, test_mode, purchases: PartnerPurchase[] }
 *  403 not_partner · 404 not_available · 500 */
export async function listPartnerPurchases(
  deps: PartnerReadDeps,
  user: AuthedUser,
): Promise<Response> {
  const fn = "consumer-partner-purchases-list";
  const partner = await partnerOrRefusal(deps.admin, user, fn);
  if (partner instanceof Response) return partner;
  try {
    const [rows, book] = await Promise.all([
      readCommissions(deps.admin, partner.id, deps.livemode),
      readReferralBook(deps.admin, [partner], deps.livemode),
    ]);
    const premierIds = rows.filter((r) => r.purchase_kind === "premier").map((
      r,
    ) => r.purchase_id);
    const creationIds = rows.filter((r) => r.purchase_kind === "place_create")
      .map((r) => r.purchase_id);
    const [premier, creations] = await Promise.all([
      readByIds<PremierPurchaseRow>(
        deps.admin,
        "premier_refill_purchases",
        "id, place_id, tier, kind",
        premierIds,
      ),
      readByIds<PlaceCreationRow>(
        deps.admin,
        "place_creation_payments",
        "id, place_id, name, plan_tier",
        creationIds,
      ),
    ]);
    const placeIds = [...premier.values(), ...creations.values()].map((r) =>
      r.place_id
    ).filter((id): id is string => !!id);
    const names = await readPlaceNames(deps.admin, placeIds);
    return json({
      ok: true,
      test_mode: !deps.livemode,
      purchases: foldPurchases(rows, premier, creations, names, book.commissions),
    });
  } catch (err) {
    console.error(`[${fn}] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "The purchases could not be read" }, 500);
  }
}

// ── The payouts ────────────────────────────────────────────────────────────

/** consumer-partner-payouts-list's whole reply, after its door.
 *  200 { ok: true, test_mode, payouts: ReferralPayout[] }
 *  403 not_partner · 404 not_available · 500 */
export async function listPartnerPayouts(deps: PartnerReadDeps, user: AuthedUser): Promise<Response> {
  const fn = "consumer-partner-payouts-list";
  const partner = await partnerOrRefusal(deps.admin, user, fn);
  if (partner instanceof Response) return partner;
  try {
    const book = await readReferralBook(deps.admin, [partner], deps.livemode);
    return json({ ok: true, test_mode: !deps.livemode, payouts: book.payouts.get(partner.id) ?? [] });
  } catch (err) {
    console.error(`[${fn}] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "The payouts could not be read" }, 500);
  }
}
