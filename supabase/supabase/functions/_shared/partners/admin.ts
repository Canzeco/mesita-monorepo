// Partners in the admin console (MESITA-5726; Genesis I2, I5, point 20): what
// Pato reads about the Partners program and the one switch he holds.
//
//   listPartnersForAdmin    admin-partners-list: every partner (the guest's
//                           name, where their Stripe account stands), each of
//                           their codes with its status and expiry, and, per
//                           code and per partner, the number of purchases and
//                           the totals paid and earned per currency, in
//                           integer minor units with the currency code; and
//                           each partner's commissions, newest first (when,
//                           which code, what was bought, paid, earned, and
//                           where the commission stands), so Manage › Partners
//                           opens a partner without a second call
//                           (MESITA-5755).
//   deactivatePartnerCode   admin-partner-code-deactivate: turns one code off
//                           (deactivated_at, deactivated_by = 'admin') and
//                           logs it in admin_operator_events naming the admin
//                           and the code.
//
// A deactivated code answers not_found at the check (_shared/partners/code.ts)
// and so cannot be applied to a new purchase; commissions already recorded
// stay as they are. A code whose partner left the program is refused the
// same way, so it reads deactivated here too, from the moment the partner
// left (partnerCodeOf, MESITA-5894). deactivated_at is the database's clock,
// never the function's: the code's created_at is the database's, and
// partner_codes_deactivated_after_created_chk compares the two. Nothing turns a code back on: the code's live range ends
// at deactivated_at (partner_codes_one_live_per_partner), so the partner can
// create a new code from that moment. Deactivating twice is harmless: the
// second call changes nothing and logs nothing.
//
// Commissions are read in this server's Stripe mode only (livemode), like
// Admin › Credit lines; the answer says test_mode.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { personName, readAllPages } from "../admin/people.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { isUuid } from "../places/place-id.ts";

export type PartnerCodeStatus = "active" | "expired" | "deactivated";
/** none = no Stripe account yet; onboarding = an account Stripe cannot pay
 *  out to yet; ready = Stripe says it can receive transfers and pay out. */
export type PartnerStripeStatus = "none" | "onboarding" | "ready";

/** One currency's figures. paid_cents: what payers were charged with the
 *  code. commission_cents: what the partner earns and keeps: pending or
 *  transferred commissions, less what a refund or a dispute took back of
 *  them (the partner console's rule, reads.ts foldPurchases and the web
 *  app's commissionTotals). transferred_cents: of that, what Mesita's
 *  transfers moved to the partner's Stripe account and Stripe did not
 *  reverse: the commission less a debt netted out of it before its
 *  transfer, less what was reversed (MESITA-5935). */
export type CurrencyTotals = {
  currency: string;
  purchases: number;
  paid_cents: number;
  commission_cents: number;
  transferred_cents: number;
};

export type AdminPartnerCode = {
  id: string;
  code: string;
  status: PartnerCodeStatus;
  created_at: string;
  expires_at: string;
  deactivated_at: string | null;
  deactivated_by: string | null;
  purchases: number;
  totals: CurrencyTotals[];
};

/** What a commission was earned on (partner_commissions.purchase_kind). */
export type PartnerPurchaseKind = "place_create" | "premier";
/** Where a commission stands (partner_commissions.status). */
export type PartnerCommissionStatus = "pending" | "transferred" | "reversed" | "owed_back" | "void";

/** One purchase that used one of the partner's codes. */
export type AdminPartnerCommission = {
  id: string;
  created_at: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  status: PartnerCommissionStatus;
  transferred_at: string | null;
};

export type AdminPartner = {
  id: string;
  consumer_id: string | null;
  name: string;
  stripe_status: PartnerStripeStatus;
  deactivated_at: string | null;
  created_at: string;
  codes: AdminPartnerCode[];
  purchases: number;
  totals: CurrencyTotals[];
  /** Every commission on the partner's codes, newest first (MESITA-5755). */
  commissions: AdminPartnerCommission[];
};

type PartnerRow = {
  id: string;
  consumer_id: string | null;
  stripe_account_id: string | null;
  stripe_livemode: boolean;
  payouts_ready: boolean;
  created_at: string;
  deactivated_at: string | null;
  consumer: { full_name: string | null; first_name: string | null; last_name: string | null } | null;
};

type CodeRow = {
  id: string;
  code: string;
  partner_id: string;
  created_at: string;
  expires_at: string;
  deactivated_at: string | null;
  deactivated_by: string | null;
};

/** What totalsByCurrency sums. */
type CommissionAmounts = {
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  status: string;
  taken_back_cents?: number | null;
  reversed_cents?: number | null;
  netted_cents?: number | null;
};

type CommissionRow = CommissionAmounts & {
  id: string;
  partner_id: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  created_at: string;
  transferred_at: string | null;
};

/** A code's status at `now`: deactivated wins over expired. Pure. */
export function partnerCodeStatus(row: { expires_at: string; deactivated_at: string | null }, now: number): PartnerCodeStatus {
  if (row.deactivated_at) return "deactivated";
  const expires = Date.parse(row.expires_at);
  return Number.isFinite(expires) && expires > now ? "active" : "expired";
}

/** A code as the check sees it: when its partner left the program, the code
 *  ended then (or at its own deactivation, whichever came first). Pure. */
export function partnerCodeOf<T extends { deactivated_at: string | null }>(row: T, partnerLeftAt: string | null): T {
  if (!partnerLeftAt) return row;
  if (row.deactivated_at && row.deactivated_at <= partnerLeftAt) return row;
  return { ...row, deactivated_at: partnerLeftAt };
}

/** Where the partner's Stripe account stands. `livemode`, when given, is the
 *  server's Stripe mode: an account of the other mode cannot be paid with
 *  this key, so it reads none (MESITA-5894). Pure. */
export function partnerStripeStatus(
  row: { stripe_account_id: string | null; payouts_ready: boolean; stripe_livemode?: boolean },
  livemode?: boolean,
): PartnerStripeStatus {
  if (!row.stripe_account_id) return "none";
  if (livemode !== undefined && row.stripe_livemode !== undefined && row.stripe_livemode !== livemode) return "none";
  return row.payouts_ready ? "ready" : "onboarding";
}

/** Commissions the partner keeps: recorded and not reversed, owed back or void. */
const KEPT = new Set(["pending", "transferred"]);

/** What the partner keeps of one commission: less what was taken back. Pure. */
export function keptCents(r: Pick<CommissionAmounts, "commission_cents" | "taken_back_cents">): number {
  return Math.max(0, r.commission_cents - (r.taken_back_cents ?? 0));
}

/** What one transferred commission's transfer left in the partner's
 *  account: what it moved (the commission less a debt netted out of it;
 *  nothing when a debt consumed it whole and no transfer was made) less what
 *  Stripe reversed. Pure. */
export function sentCents(r: Pick<CommissionAmounts, "commission_cents" | "netted_cents" | "reversed_cents">): number {
  return Math.max(0, r.commission_cents - (r.netted_cents ?? 0) - (r.reversed_cents ?? 0));
}

/** Sums commission rows per currency, currencies in alphabetical order. Pure. */
export function totalsByCurrency(rows: CommissionAmounts[]): CurrencyTotals[] {
  const by = new Map<string, CurrencyTotals>();
  for (const r of rows) {
    const t = by.get(r.currency) ??
      { currency: r.currency, purchases: 0, paid_cents: 0, commission_cents: 0, transferred_cents: 0 };
    t.purchases += 1;
    t.paid_cents += r.amount_paid_cents;
    if (KEPT.has(r.status)) t.commission_cents += keptCents(r);
    if (r.status === "transferred") t.transferred_cents += sentCents(r);
    by.set(r.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/** Folds the three reads into the answer, newest partner first. Pure. */
export function foldPartners(
  partners: PartnerRow[],
  codes: CodeRow[],
  commissions: CommissionRow[],
  now: number,
  livemode?: boolean,
): AdminPartner[] {
  const codesOf = new Map<string, CodeRow[]>();
  for (const c of codes) codesOf.set(c.partner_id, [...(codesOf.get(c.partner_id) ?? []), c]);
  const commissionsOf = new Map<string, CommissionRow[]>();
  for (const c of commissions) {
    const key = `${c.partner_id}\u0000${c.code}`;
    commissionsOf.set(key, [...(commissionsOf.get(key) ?? []), c]);
  }

  return [...partners]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((p) => {
      const mine = [...(codesOf.get(p.id) ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
      const allRows: CommissionRow[] = [];
      const outCodes = mine.map((own): AdminPartnerCode => {
        const rows = commissionsOf.get(`${p.id}\u0000${own.code}`) ?? [];
        allRows.push(...rows);
        // A partner who left: their codes are refused from then on.
        const c = partnerCodeOf(own, p.deactivated_at);
        return {
          id: c.id,
          code: c.code,
          status: partnerCodeStatus(c, now),
          created_at: c.created_at,
          expires_at: c.expires_at,
          deactivated_at: c.deactivated_at,
          deactivated_by: c.deactivated_at === own.deactivated_at ? own.deactivated_by : null,
          purchases: rows.length,
          totals: totalsByCurrency(rows),
        };
      });
      return {
        id: p.id,
        consumer_id: p.consumer_id,
        name: p.consumer ? personName(p.consumer) : p.consumer_id ? "No name yet" : "Deleted account",
        stripe_status: partnerStripeStatus(p, livemode),
        deactivated_at: p.deactivated_at,
        created_at: p.created_at,
        codes: outCodes,
        purchases: allRows.length,
        totals: totalsByCurrency(allRows),
        commissions: allRows
          .map((r): AdminPartnerCommission => ({
            id: r.id,
            created_at: r.created_at,
            code: r.code,
            purchase_kind: r.purchase_kind,
            amount_paid_cents: r.amount_paid_cents,
            commission_cents: r.commission_cents,
            currency: r.currency,
            status: r.status as PartnerCommissionStatus,
            transferred_at: r.transferred_at,
          }))
          .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)),
      };
    });
}

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** admin-partners-list's whole answer, after its door.
 *  200 { ok: true, test_mode, partners: AdminPartner[] } · 500 list_failed */
export async function listPartnersForAdmin(
  admin: SupabaseClient,
  opts: { livemode: boolean; now?: number },
): Promise<Response> {
  let partners: PartnerRow[], codes: CodeRow[], commissions: CommissionRow[];
  try {
    [partners, codes, commissions] = await Promise.all([
      readAllPages<PartnerRow>((from, to) =>
        admin.from("partners")
          .select("id, consumer_id, stripe_account_id, stripe_livemode, payouts_ready, created_at, deactivated_at, consumer:consumers(full_name, first_name, last_name)")
          .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as Page<PartnerRow>
      ),
      readAllPages<CodeRow>((from, to) =>
        admin.from("partner_codes")
          .select("id, code, partner_id, created_at, expires_at, deactivated_at, deactivated_by")
          .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as Page<CodeRow>
      ),
      readAllPages<CommissionRow>((from, to) =>
        admin.from("partner_commissions")
          .select("id, partner_id, code, purchase_kind, amount_paid_cents, commission_cents, currency, status, created_at, transferred_at, taken_back_cents, reversed_cents, netted_cents")
          .eq("livemode", opts.livemode)
          .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as Page<CommissionRow>
      ),
    ]);
  } catch (err) {
    return json({ ok: false, error: `list_failed: ${err instanceof Error ? err.message : String(err)}` }, 500);
  }
  return json({
    ok: true,
    test_mode: !opts.livemode,
    partners: foldPartners(partners, codes, commissions, opts.now ?? Date.now(), opts.livemode),
  });
}

/** The one insert of partner_codes (this module stays the table's one
 *  writer): a partner's new code, made by consumer-partner-code-create
 *  (code.ts createPartnerCode, MESITA-5743). The database is the last word
 *  under a race: a code string already held answers `taken` (23505, the
 *  unique code), a second live code of the same partner answers
 *  `has_active_code` (23P01, partner_codes_one_live_per_partner). */
export async function insertPartnerCode(
  admin: SupabaseClient,
  row: { partnerId: string; code: string; expiresAt: string },
): Promise<
  | { status: "inserted"; row: { code: string; created_at: string; expires_at: string; deactivated_at: string | null } }
  | { status: "taken" }
  | { status: "has_active_code" }
> {
  const { data, error } = await admin.from("partner_codes")
    .insert({ partner_id: row.partnerId, code: row.code, expires_at: row.expiresAt })
    .select("code, created_at, expires_at, deactivated_at").single();
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "23505") return { status: "taken" };
    if (code === "23P01") return { status: "has_active_code" };
    throw new Error(`partner_codes insert: ${error.message}`);
  }
  return { status: "inserted", row: data as { code: string; created_at: string; expires_at: string; deactivated_at: string | null } };
}

const SOURCE = "admin-partner-code-deactivate";

/** Postgres reads the timestamptz input 'now' as the current transaction's
 *  start time: a write that sends it is stamped by the database's clock, not
 *  the function's (MESITA-5894). */
export const DB_NOW = "now";

/** admin-partner-code-deactivate's whole answer, after its door.
 *  Body: { code_id: uuid }
 *  200 { ok: true, code_id, code, deactivated_at, already: boolean }
 *  400 bad_request · 404 not_found · 500 */
export async function deactivatePartnerCode(
  admin: SupabaseClient,
  actor: { id: string },
  body: Record<string, unknown>,
): Promise<Response> {
  const codeId = body.code_id;
  if (!isUuid(codeId)) return json({ ok: false, code: "bad_request", error: "code_id must be a partner code id" }, 400);

  // Only a live row is changed, so of two calls at once one wins and the
  // other finds nothing to change: one deactivated_at, one ledger row.
  // DB_NOW is Postgres's own 'now' input: the database stamps the time from
  // its clock (the transaction's start), the clock created_at came from.
  const { data: changed, error: updErr } = await admin.from("partner_codes")
    .update({ deactivated_at: DB_NOW, deactivated_by: "admin" })
    .eq("id", codeId).is("deactivated_at", null)
    .select("id, code, partner_id, deactivated_at").maybeSingle();
  if (updErr) return json({ ok: false, error: `partner_codes: ${updErr.message}` }, 500);

  if (changed) {
    const row = changed as { id: string; code: string; partner_id: string; deactivated_at: string };
    await recordAdminOperatorEvent(admin, {
      verb: "update",
      outcome: "succeeded",
      actorUserId: actor.id,
      source: SOURCE,
      detail: { action: "partner_code_deactivate", code_id: row.id, code: row.code, partner_id: row.partner_id },
    });
    console.log("partner_code_deactivated", JSON.stringify({ code_id: row.id, partner_id: row.partner_id }));
    return json({ ok: true, code_id: row.id, code: row.code, deactivated_at: row.deactivated_at, already: false });
  }

  const { data: existing, error: readErr } = await admin.from("partner_codes")
    .select("id, code, deactivated_at").eq("id", codeId).maybeSingle();
  if (readErr) return json({ ok: false, error: `partner_codes: ${readErr.message}` }, 500);
  if (!existing) return json({ ok: false, code: "not_found", error: "No partner code has that id." }, 404);
  const row = existing as { id: string; code: string; deactivated_at: string | null };
  return json({ ok: true, code_id: row.id, code: row.code, deactivated_at: row.deactivated_at, already: true });
}
