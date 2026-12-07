// What a partner reads about their own code and money (MESITA-5743; Genesis
// I2, I4, point 20). The partner console has four things: Stripe onboarding
// and its status (connect.ts), the code (code.ts creates it; this file reads
// it), the purchases that used the code with the commission of each, and the
// payouts.
//
//   readPartnerCodes / partnerCodeView / readPartnerCodeView
//                       the code consumer-partner-get answers: the live one
//                       with its expiry, or else the last one with why it
//                       ended (expired, deactivated); a code in its renewal
//                       grace that renews reads live (MESITA-5934)
//   listPartnerPurchases
//                       consumer-partner-purchases-list: the partner's rows
//                       of partner_commissions, newest first: when, what was
//                       bought (place creation, Pro, Max, upgrade, renewal),
//                       the place's public name, what was paid, the
//                       commission (less what a refund or a dispute took
//                       back, MESITA-5786) and where it stands
//   listPartnerPayouts  consumer-partner-payouts-list: the transfers Mesita
//                       made to the partner's account (the commission rows
//                       with a transfer id), and whether Stripe's Express
//                       dashboard (where the bank payouts live) can be
//                       opened. The one-time login link is made only when
//                       the button is tapped (body { dashboard_link: true }),
//                       never on a read (MESITA-5894). It lists what Mesita
//                       knows; it does not copy Stripe's payout schedule.
//
// Only the caller's own partner row is ever read: every read filters on the
// partner id that readPartner found for the signed-in guest. No payer name
// and no place owner data leave here; the place's public name is the one
// place field. Every amount is in integer minor units with its currency.
// Commissions are read in this server's Stripe mode only (livemode), like
// Admin › Partners.
//
// Everything here is behind genesis_partners: off, 404 not_available before
// any read of partners and without calling Stripe.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { readAllPages } from "../admin/people.ts";
import { readPlaces } from "../places/place-read.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import {
  asRenewed,
  keptCents,
  partnerCodeOf,
  type PartnerCodeStatus,
  partnerCodeStatus,
  type PartnerCommissionStatus,
  type PartnerPurchaseKind,
  readRenewingCodes,
} from "./admin.ts";

// ── The partner row ────────────────────────────────────────────────────────

export type PartnerRow = {
  id: string;
  consumer_id: string | null;
  stripe_account_id: string | null;
  stripe_livemode: boolean;
  payouts_ready: boolean;
  deactivated_at: string | null;
  /** When the guest joined; bounds the Stripe account lookup (connect.ts). */
  created_at?: string | null;
};

export const PARTNER_COLUMNS =
  "id, consumer_id, stripe_account_id, stripe_livemode, payouts_ready, deactivated_at, created_at";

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

/** The guest's partners row, written first when there is none
 *  (MESITA-6280: making a code or starting Stripe both join the program).
 *  Two first taps at once: the unique consumer_id keeps one row, and both
 *  read it back. "no_profile" when the guest has no consumers row yet
 *  (partners.consumer_id points at public.consumers). Throws on a failed
 *  read or write. */
export async function ensurePartner(admin: SupabaseClient, consumerId: string): Promise<PartnerRow | "no_profile"> {
  const found = await readPartner(admin, consumerId);
  if (found) return found;
  const { error } = await admin.from("partners").upsert({ consumer_id: consumerId }, { onConflict: "consumer_id", ignoreDuplicates: true });
  if (error) {
    if ((error as { code?: string }).code === "23503") return "no_profile";
    throw new Error(`partners insert: ${error.message}`);
  }
  const partner = await readPartner(admin, consumerId);
  if (!partner) throw new Error("partners: the row just written could not be read");
  return partner;
}

/** The answer of a guest who cannot join yet: no consumers row. */
export function partnerNoProfile(): Response {
  return json({ ok: false, code: "no_profile", error: "Finish setting up your Mesita account first" }, 409);
}

/** Every partner function's answer while genesis_partners is off. */
export function partnersNotAvailable(): Response {
  return json({
    ok: false,
    code: "not_available",
    error: "Partners isn't available yet",
  }, 404);
}

// ── The code ───────────────────────────────────────────────────────────────

export type PartnerCodeRow = {
  code: string;
  created_at: string;
  expires_at: string;
  deactivated_at: string | null;
};

/** What the partner reads about their code. ended_at is when a code that
 *  no longer works stopped working (its deactivation or its expiry). */
export type PartnerCodeView = {
  code: string;
  status: PartnerCodeStatus;
  created_at: string;
  expires_at: string;
  ended_at: string | null;
};

/** Every code of one partner, newest first. Throws on a failed read. */
export async function readPartnerCodes(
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
 *  plan's year or not), a new Pro or Max year, an upgrade to Max, or a
 *  renewal. */
export type PartnerBought =
  | "place_create"
  | "pro"
  | "max"
  | "upgrade"
  | "renewal";
export type PartnerPlan = "pro" | "max";

export type PartnerPurchase = {
  id: string;
  created_at: string;
  code: string;
  bought: PartnerBought;
  /** The plan bought with it: the bundle with a place creation, the plan of
   *  a new year, an upgrade (always max) or a renewal; null for a place
   *  bought alone or a purchase that can no longer be read. */
  plan: PartnerPlan | null;
  /** The place's public name; null when it cannot be read. */
  place_name: string | null;
  amount_paid_cents: number;
  /** What the partner keeps of this commission: what was earned less what a
   *  refund or a dispute took back (MESITA-5786). */
  commission_cents: number;
  /** What a refund or a dispute took back of it; 0 when nothing was. */
  taken_back_cents: number;
  /** Of that, what the partner still owes (it comes off their next
   *  commissions); 0 when nothing is owed. */
  owed_back_cents: number;
  /** A debt of the partner's taken out of this commission before its
   *  transfer; 0 when none. */
  netted_cents: number;
  currency: string;
  status: PartnerCommissionStatus;
};

type CommissionRow = {
  id: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  purchase_id: string;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  status: PartnerCommissionStatus;
  created_at: string;
  stripe_transfer_id: string | null;
  transferred_at: string | null;
  reversed_at: string | null;
  taken_back_cents?: number | null;
  owed_back_cents?: number | null;
  recovered_cents?: number | null;
  netted_cents?: number | null;
};

const COMMISSION_COLUMNS =
  "id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, status, created_at, stripe_transfer_id, transferred_at, reversed_at, taken_back_cents, owed_back_cents, recovered_cents, netted_cents";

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
    return {
      id: r.id,
      created_at: r.created_at,
      code: r.code,
      ...boughtOf(r, p, c),
      place_name,
      amount_paid_cents: r.amount_paid_cents,
      // The one rule Admin › Partners sums too (admin.ts keptCents).
      commission_cents: keptCents(r),
      taken_back_cents: r.taken_back_cents ?? 0,
      owed_back_cents: Math.max(
        0,
        (r.owed_back_cents ?? 0) - (r.recovered_cents ?? 0),
      ),
      netted_cents: r.netted_cents ?? 0,
      currency: r.currency,
      status: r.status,
    };
  });
}

export type PartnerReadDeps = {
  admin: SupabaseClient;
  /** Mesita's payments key as a client, or null when it is not set. */
  stripe: StripeCall | null;
  /** The key's universe; commissions of the other mode are not read. */
  livemode: boolean;
};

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
    return json({ ok: false, error: "Partners could not be read" }, 500);
  }
  if (!partner) return notPartner();
  return partner;
}

export function notPartner(): Response {
  return json({
    ok: false,
    code: "not_partner",
    error: "Connect Stripe first to join the Partners program",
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
    const rows = await readCommissions(deps.admin, partner.id, deps.livemode);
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
      purchases: foldPurchases(rows, premier, creations, names),
    });
  } catch (err) {
    console.error(`[${fn}] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "The purchases could not be read" }, 500);
  }
}

// ── The payouts ────────────────────────────────────────────────────────────

/** One transfer Mesita made to the partner's account. */
export type PartnerTransfer = {
  id: string;
  transfer_id: string;
  created_at: string;
  transferred_at: string | null;
  reversed_at: string | null;
  amount_cents: number;
  currency: string;
  /** transferred, or reversed / owed_back when it was taken back. */
  status: PartnerCommissionStatus;
};

/** The commission rows that carry a transfer, newest transfer first. Pure. */
export function foldTransfers(rows: CommissionRow[]): PartnerTransfer[] {
  return rows
    .filter((r) => !!r.stripe_transfer_id)
    .map((r) => ({
      id: r.id,
      transfer_id: r.stripe_transfer_id as string,
      created_at: r.created_at,
      transferred_at: r.transferred_at,
      reversed_at: r.reversed_at,
      // What the transfer moved: the commission less a debt netted out of it.
      amount_cents: Math.max(0, r.commission_cents - (r.netted_cents ?? 0)),
      currency: r.currency,
      status: r.status,
    }))
    .sort((a, b) =>
      (b.transferred_at ?? b.created_at).localeCompare(
        a.transferred_at ?? a.created_at,
      ) || a.id.localeCompare(b.id)
    );
}

/** Can the partner open Stripe's Express dashboard? An account in this
 *  Stripe mode that Stripe says can pay out (a login link is refused to an
 *  account still onboarding), and a payments key. Pure. */
export function partnerHasDashboard(
  partner: PartnerRow,
  deps: { stripe: StripeCall | null; livemode: boolean },
): boolean {
  return !!deps.stripe && !!partner.stripe_account_id &&
    partner.stripe_livemode === deps.livemode && partner.payouts_ready;
}

/** consumer-partner-payouts-list's whole reply, after its door.
 *  Body: {} for the read; { dashboard_link: true } when the button is tapped.
 *
 *  dashboard says whether the Express dashboard can be opened (no Stripe
 *  call is made to say it). dashboard_url is a one-time Stripe login link,
 *  made only on { dashboard_link: true } (a POST to Stripe), else null; null
 *  too when Stripe refuses one.
 *  200 { ok: true, test_mode, transfers: PartnerTransfer[], dashboard, dashboard_url }
 *  403 not_partner · 404 not_available · 500 */
export async function listPartnerPayouts(
  deps: PartnerReadDeps,
  user: AuthedUser,
  body: Record<string, unknown> = {},
): Promise<Response> {
  const fn = "consumer-partner-payouts-list";
  const partner = await partnerOrRefusal(deps.admin, user, fn);
  if (partner instanceof Response) return partner;
  let transfers: PartnerTransfer[];
  try {
    transfers = foldTransfers(
      await readCommissions(deps.admin, partner.id, deps.livemode),
    );
  } catch (err) {
    console.error(`[${fn}] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "The payouts could not be read" }, 500);
  }
  const dashboard = partnerHasDashboard(partner, deps);
  let dashboardUrl: string | null = null;
  if (body.dashboard_link === true && dashboard && deps.stripe) {
    try {
      const link = await deps.stripe(
        "POST",
        `accounts/${partner.stripe_account_id}/login_links`,
      );
      dashboardUrl = typeof link.url === "string" ? link.url : null;
    } catch (err) {
      console.warn(`[${fn}] ${user.id}: login link ${errorMessage(err)}`);
    }
  }
  return json({
    ok: true,
    test_mode: !deps.livemode,
    transfers,
    dashboard,
    dashboard_url: dashboardUrl,
  });
}
