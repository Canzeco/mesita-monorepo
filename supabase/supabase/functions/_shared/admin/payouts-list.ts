// Admin › Payouts (MESITA-7133): the two lists behind admin-payouts-get, one
// row per thing staff can pay or must wait for, each in one section.
//
//   refunds     one guest's Refund, under the Commerce account that ended.
//   referrals   one person and currency: everything that can be paid added
//               up, what they owe back taken off (referral_ledger). What was
//               already sent is one row per payout.
//
// Nothing is decided here. Where a Refund stands is refundState's, where a
// payout stands payoutState's, what a person is owed referral_ledger's: a row
// is `ready` only when a press of Pay would send it. `can` names the presses
// the shared functions accept for it. Never a bank detail: Mesita has none.
//
// Everything is read in the payouts' Stripe mode, the only one Pay pays in.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { nonBlank } from "../core/input.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { fxStore, usdRate } from "../business/fx.ts";
import { type CommissionPayoutDeps } from "../partners/commission-payout.ts";
import { readReferralRows, type ReferralRows } from "../partners/commission-ledger.ts";
import { type PayoutKind, type PayoutMoney, payoutMoney, payoutState } from "../payouts/payout.ts";
import { readRefunds, type RefundFacts, refundState } from "../refunds/refund.ts";
import { personName, readAllPages } from "./people.ts";

export type PayoutsPage = "refunds" | "referrals";
export const PAGE_KIND: Record<PayoutsPage, PayoutKind> = { refunds: "refund", referrals: "referral" };

export type PayoutSection = "ready" | "needs_bank" | "clearing" | "on_hold" | "waiting" | "not_recovered" | "on_its_way" | "problem" | "paid";

export type PayoutListRow = {
  key: string;
  stands: PayoutSection;
  consumer_id: string | null;
  name: string;
  /** The guest's number in Mesita. */
  code: string | null;
  amount_cents: number;
  currency: string;
  /** Already taken off `amount_cents` (a referral's ready row), or what keeps it on hold. */
  owed_back_cents: number;
  /** The section's date: the day the money clears, was sent, was paid or was given up. */
  at: string | null;
  /** Why it stands there: Stripe's failure code, or one of not_confirmed ·
   *  check_stripe · no_account · account_closed · place_owes · bank_changed ·
   *  disputed · owed_back · below_minimum · waits_for_payout. */
  why: string | null;
  can: Array<"pay" | "cancel">;
  payout_id: string | null;
  refund_id: string | null;
  /** Refunds: the account that ended. */
  account: { id: string; number: number; place_id: string; place_name: string; ended_at: string } | null;
};

export type Person = { name: string; code: string | null; closed: boolean };
type PersonRow = { full_name: string | null; first_name: string | null; last_name: string | null; code: string | null; deleted_at: string | null };

const PERSON_COLUMNS = "full_name, first_name, last_name, code, deleted_at";
const person = (r: PersonRow): Person => ({ name: r.deleted_at ? "Closed account" : personName(r), code: nonBlank(r.code), closed: !!r.deleted_at });
const GONE: Person = { name: "Deleted account", code: null, closed: true };

/** When a changed bank account can be paid, or null when it can now. The same
 *  rule payout_open refuses with (bank_changed). Pure. */
function bankWait(changedAt: string | null | undefined, days: number | null, nowMs: number): string | null {
  if (!changedAt || !days) return null;
  const at = Date.parse(changedAt) + days * 86_400_000;
  return at > nowMs ? new Date(at).toISOString() : null;
}

// ── Refunds ────────────────────────────────────────────────────────────────

export type RefundReads = {
  refunds: RefundFacts[];
  people: Map<string, Person>;
  accounts: Map<string, { number: number; place_name: string }>;
  bankChangedAt: Map<string, string>;
  waitDays: number | null;
};

/** Every Refund above zero, in its section. Pure. */
export function refundRows(r: RefundReads, nowMs: number): PayoutListRow[] {
  return r.refunds.flatMap((f): PayoutListRow[] => {
    const at = refundState(f, nowMs);
    if (!at) return [];
    const who = (f.consumer_id ? r.people.get(f.consumer_id) : null) ?? GONE;
    const account = r.accounts.get(f.commerce_account_id);
    const row: PayoutListRow = {
      key: `refund:${f.refund_id}`,
      stands: at.state,
      consumer_id: f.consumer_id,
      name: who.name,
      code: who.code,
      amount_cents: f.amount_cents,
      currency: f.currency,
      owed_back_cents: 0,
      at: null,
      why: at.reason,
      can: [],
      payout_id: f.payout?.id ?? null,
      refund_id: f.refund_id,
      account: {
        id: f.commerce_account_id,
        number: account?.number ?? 0,
        place_id: f.place_id,
        place_name: account?.place_name ?? "Unnamed place",
        ended_at: f.ended_at,
      },
    };
    switch (at.state) {
      case "ready": {
        const wait = bankWait(f.consumer_id ? r.bankChangedAt.get(f.consumer_id) : null, r.waitDays, nowMs);
        return [wait ? { ...row, stands: "clearing", at: wait, why: "bank_changed" } : { ...row, can: ["pay"] }];
      }
      case "needs_bank":
        // An unclaimed gift whose sender is gone: no press can ever pay it.
        if (!f.consumer_id) return [{ ...row, stands: "problem", why: "no_account" }];
        return [{ ...row, why: at.reason ?? (who.closed ? "account_closed" : null) }];
      case "clearing":
        return [{ ...row, at: f.available_on }];
      case "not_recovered":
        return [{ ...row, at: f.not_recovered_at }];
      case "on_its_way":
        return [{ ...row, at: f.payout?.created_at ?? null }];
      case "paid":
        return [{ ...row, at: f.payout?.posted_at ?? null }];
      case "problem":
        row.at = f.payout?.created_at ?? null;
        if (at.reason === "check_stripe") return [row];
        // A press waits until the place has paid again.
        if (f.account_status !== "settled") return [{ ...row, why: "place_owes" }];
        return [{ ...row, can: f.payout?.status === "needs_staff" ? ["pay", "cancel"] : ["pay"] }];
      default:
        return [row];
    }
  });
}

// ── Referrals ──────────────────────────────────────────────────────────────

export type ReferrerRow = { id: string; consumer_id: string | null; person: Person | null };

/** Every person's money, one row per person, currency and section, and one
 *  per payout sent. Pure. */
export function referralRows(partners: ReadonlyArray<ReferrerRow>, reads: ReferralRows, waitDays: number | null, nowMs: number): PayoutListRow[] {
  const payeeOf = new Map(reads.payees.map((p) => [p.consumer_id, p]));
  const standingsOf = Map.groupBy(reads.standings, (s) => s.partner_id);
  const ledgerOf = Map.groupBy(reads.ledger, (l) => l.partner_id);
  const payoutsOf = Map.groupBy(reads.payouts.filter((p) => p.status !== "canceled"), (p) => p.payee_id);

  return partners.flatMap((partner): PayoutListRow[] => {
    const payee = (partner.consumer_id ? payeeOf.get(partner.consumer_id) : null) ?? null;
    const who = partner.person ?? GONE;
    const payouts = ((payee ? payoutsOf.get(payee.id) : null) ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const out: PayoutListRow[] = [];
    const add = (currency: string, section: PayoutSection, amount_cents: number, over: Partial<PayoutListRow> = {}) =>
      out.push({
        key: `${over.payout_id && section !== "ready" ? `payout:${over.payout_id}` : partner.id}:${currency}:${section}:${over.why ?? ""}`,
        stands: section,
        consumer_id: partner.consumer_id,
        name: who.name,
        code: who.code,
        amount_cents,
        currency,
        owed_back_cents: 0,
        at: null,
        why: null,
        can: [],
        payout_id: null,
        refund_id: null,
        account: null,
        ...over,
      });

    for (const p of payouts) {
      if (p.status !== "sending" && p.status !== "posted") continue;
      const at = payoutState(payee, p, nowMs);
      if (at.state === "problem") add(p.currency, "problem", p.amount_cents, { at: p.created_at, why: at.reason, payout_id: p.id, can: at.reason === "check_stripe" ? [] : ["pay"] });
      else add(p.currency, at.state === "paid" ? "paid" : "on_its_way", p.amount_cents, { at: at.state === "paid" ? p.posted_at : p.created_at, payout_id: p.id });
    }

    const standings = Map.groupBy(standingsOf.get(partner.id) ?? [], (s) => s.currency);
    for (const [currency, rows] of standings) {
      const sum = (standing: string) => rows.reduce((t, s) => (s.standing === standing ? t + s.kept_cents : t), 0);
      const clearing = sum("clearing");
      if (clearing > 0) {
        const days = rows.flatMap((s) => (s.standing === "clearing" && s.payable_at && Date.parse(s.payable_at) > nowMs ? [s.payable_at] : [])).sort();
        add(currency, "clearing", clearing, { at: days[0] ?? null });
      }
      const held = sum("on_hold");
      if (held > 0) add(currency, "on_hold", held, { why: "disputed" });
    }

    // What the next press of Pay would send, in the one place it stands.
    for (const l of ledgerOf.get(partner.id) ?? []) {
      if (l.payable_cents <= 0) continue;
      const owed_back_cents = Math.max(0, l.debt_cents);
      const next = (section: PayoutSection, over: Partial<PayoutListRow> = {}) => add(l.currency, section, l.amount_cents, { owed_back_cents, ...over });
      const mine = payouts.filter((p) => p.currency === l.currency);
      const failed = mine.find((p) => p.status === "needs_staff") ?? mine.find((p) => p.status === "needs_bank") ?? null;
      const at = payoutState(payee, failed, nowMs);
      const wait = bankWait(payee?.bank_changed_at, waitDays, nowMs);
      if (l.amount_cents <= 0) add(l.currency, "on_hold", l.payable_cents, { owed_back_cents, why: "owed_back" });
      else if (!partner.consumer_id) next("problem", { why: "no_account" });
      // Pay finishes the one Stripe never confirmed before anything new.
      else if (mine.some((p) => p.status === "sending" && !p.stripe_payout_id)) next("on_hold", { why: "waits_for_payout" });
      else if (l.below_minimum) next("on_hold", { why: "below_minimum" });
      else if (at.state === "problem") next("problem", { at: failed!.created_at, why: at.reason, payout_id: failed!.id, can: ["pay", "cancel"] });
      else if (at.state === "needs_bank") next("needs_bank", { why: at.reason ?? (who.closed ? "account_closed" : null) });
      else if (wait) next("clearing", { at: wait, why: "bank_changed" });
      else next("ready", { can: ["pay"] });
    }
    return out;
  });
}

// ── The money at the top ───────────────────────────────────────────────────

export type ReadyTotal = { currency: string; people: number; cents: number };

/** What is ready, per currency. Pure. */
export function readyTotals(rows: PayoutListRow[]): ReadyTotal[] {
  return [...Map.groupBy(rows.filter((r) => r.stands === "ready"), (r) => r.currency)]
    .map(([currency, mine]) => ({ currency, people: new Set(mine.map((r) => r.consumer_id)).size, cents: mine.reduce((t, r) => t + r.amount_cents, 0) }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/** Pesos (or another currency) per dollar, with its day, or null when unknown. */
export type RateOf = (currency: string) => Promise<{ rate: string; rate_date: string } | null>;

/** The dollars everything ready needs. A Stripe financial account holds
 *  dollars only, so money owed in pesos is counted at the day's ECB rate:
 *  `rate_date` says so, and Stripe's own rate and fee decide. Null when a rate
 *  is missing. */
export async function readyInUsd(ready: ReadyTotal[], rateOf: RateOf): Promise<{ usd_cents: number; rate_date: string | null } | null> {
  let usd_cents = 0;
  let rate_date: string | null = null;
  for (const t of ready) {
    if (t.currency === "usd") {
      usd_cents += t.cents;
      continue;
    }
    const r = await rateOf(t.currency);
    if (!r) return null;
    usd_cents += Math.ceil(t.cents / Number(r.rate));
    rate_date = r.rate_date;
  }
  return { usd_cents, rate_date };
}

// ── The read ───────────────────────────────────────────────────────────────

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function byIds<T>(admin: SupabaseClient, table: string, columns: string, ids: string[]): Promise<T[]> {
  const out: T[] = [];
  for (const chunk of chunked([...new Set(ids)], ID_CHUNK)) {
    const { data, error } = await admin.from(table).select(columns).in("id", chunk);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as unknown as T[]));
  }
  return out;
}

const REFUND_PAGE = 1000;

async function readRefundRows(admin: SupabaseClient, livemode: boolean, waitDays: number | null, nowMs: number): Promise<PayoutListRow[]> {
  const refunds: RefundFacts[] = [];
  for (;;) {
    const page = await readRefunds(admin, { livemode, limit: REFUND_PAGE, offset: refunds.length });
    refunds.push(...page);
    if (page.length < REFUND_PAGE) break;
  }
  const guests = refunds.flatMap((r) => (r.consumer_id ? [r.consumer_id] : []));
  const [people, accounts, places, payees] = await Promise.all([
    byIds<PersonRow & { id: string }>(admin, "consumers", `id, ${PERSON_COLUMNS}`, guests),
    byIds<{ id: string; number: number }>(admin, "commerce_accounts", "id, number", refunds.map((r) => r.commerce_account_id)),
    byIds<{ id: string; name: string | null }>(admin, "places", "id, name", refunds.map((r) => r.place_id)),
    waitDays
      ? readAllPages<{ consumer_id: string; bank_changed_at: string }>((from, to) =>
        admin.from("payees").select("consumer_id, bank_changed_at").eq("livemode", livemode).not("bank_changed_at", "is", null)
          .order("id").range(from, to) as unknown as Page<{ consumer_id: string; bank_changed_at: string }>
      )
      : [],
  ]);
  const placeName = new Map(places.map((p) => [p.id, nonBlank(p.name) ?? "Unnamed place"]));
  const placeOf = new Map(refunds.map((r) => [r.commerce_account_id, r.place_id]));
  return refundRows({
    refunds,
    people: new Map(people.map((p) => [p.id, person(p)])),
    accounts: new Map(accounts.map((a) => [a.id, { number: a.number, place_name: placeName.get(placeOf.get(a.id) ?? "") ?? "Unnamed place" }])),
    bankChangedAt: new Map(payees.map((p) => [p.consumer_id, p.bank_changed_at])),
    waitDays,
  }, nowMs);
}

async function readReferrerRows(admin: SupabaseClient, livemode: boolean, waitDays: number | null, nowMs: number): Promise<PayoutListRow[]> {
  type Raw = { id: string; consumer_id: string | null; consumer: PersonRow | null };
  const partners = await readAllPages<Raw>((from, to) =>
    admin.from("partners").select(`id, consumer_id, consumer:consumers(${PERSON_COLUMNS})`).order("id").range(from, to) as unknown as Page<Raw>
  );
  const rows = partners.map((p) => ({ id: p.id, consumer_id: p.consumer_id, person: p.consumer ? person(p.consumer) : null }));
  return referralRows(rows, await readReferralRows(admin, rows, livemode), waitDays, nowMs);
}

const SECTIONS: PayoutSection[] = ["ready", "needs_bank", "clearing", "on_hold", "waiting", "not_recovered", "on_its_way", "problem", "paid"];
/** How many paid rows the page carries; `paid_count` is all of them. */
const PAID_SHOWN = 100;

/** Ready and the rest by place and name; a dated section by its date, the
 *  next to clear first, the last sent or paid first. Pure. */
export function sortRows(rows: PayoutListRow[]): PayoutListRow[] {
  const words = (r: PayoutListRow) => `${r.account ? `${r.account.ended_at}${r.account.id}` : ""}`;
  return [...rows].sort((a, b) => {
    const section = SECTIONS.indexOf(a.stands) - SECTIONS.indexOf(b.stands);
    if (section) return section;
    if (a.stands === "paid") return (b.at ?? "").localeCompare(a.at ?? "") || a.key.localeCompare(b.key);
    const account = words(b).localeCompare(words(a));
    if (account) return account;
    if (a.stands === "clearing") return (a.at ?? "9").localeCompare(b.at ?? "9") || a.key.localeCompare(b.key);
    if (a.stands === "on_its_way" || a.stands === "problem") return (b.at ?? "").localeCompare(a.at ?? "") || a.key.localeCompare(b.key);
    return a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
  });
}

/** admin-payouts-get's whole answer, after its door. Reads with the flag off
 *  too: then `money` says why nothing can be paid, and no amount of Stripe's.
 *  Throws on a failed read. */
export async function listPayouts(deps: CommissionPayoutDeps, page: PayoutsPage, rateOf?: RateOf, nowMs: number = Date.now()): Promise<Response> {
  const { admin, livemode } = deps;
  const { data, error } = await admin.from("payout_config").select("bank_change_wait_days").eq("livemode", livemode).maybeSingle();
  if (error) throw new Error(`payout_config: ${error.message}`);
  const waitDays = (data as { bank_change_wait_days: number | null } | null)?.bank_change_wait_days ?? null;

  const [rows, sent] = await Promise.all([
    page === "refunds" ? readRefundRows(admin, livemode, waitDays, nowMs) : readReferrerRows(admin, livemode, waitDays, nowMs),
    payoutMoney(deps, PAGE_KIND[page]),
  ]);
  // Commissions are read again at Stripe before they are paid, with another key.
  const money: PayoutMoney = sent.open && page === "referrals" && !deps.charges ? { open: false, why: "stripe_off" } : sent;

  const ready = readyTotals(rows);
  const available = money.open ? money.available_usd_cents : null;
  const ecb: RateOf = async (currency) => {
    const r = await usdRate(fxStore(admin), currency);
    return r.ok ? { rate: r.rate, rate_date: r.rate_date } : null;
  };
  const needs = available === null ? null : await readyInUsd(ready, rateOf ?? ecb);
  const paid = rows.filter((r) => r.stands === "paid").length;
  let shown = 0;
  return json({
    ok: true,
    page,
    test_mode: !livemode,
    money,
    ready,
    needs_usd_cents: needs?.usd_cents ?? null,
    rate_date: needs?.rate_date ?? null,
    short_usd_cents: needs && available !== null ? Math.max(0, needs.usd_cents - available) : null,
    paid_count: paid,
    rows: sortRows(rows).filter((r) => r.stands !== "paid" || ++shown <= PAID_SHOWN),
  });
}
