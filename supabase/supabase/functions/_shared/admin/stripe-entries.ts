// admin-stripe-entries-list · Admin › Sales (MESITA-7452, Pato 2026-12-18:
// "kinda like an excel of my stripe entries"): every balance entry Stripe
// keeps, on Mesita's own account and on each place's, read live and merged,
// newest first. Read-only; nothing is stored.
//
// THE CURSOR names, per source, the last entry shown ("self_live:txn_1,
// acct_A:txn_2"), or `end` once a source has no more. A source with nothing
// shown yet is absent, so it is read from its newest again. That is also what
// happens to a source that failed: it keeps the place it had, so nothing is
// skipped, and the screen sorts what arrives late into its date.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import {
  boostLivemode,
  paymentsLivemode,
  paymentsStripeKey,
  secretKeyFor,
  type StripeCall,
  stripeClient,
  StripeError,
  stripeObjectId,
} from "../integrations/stripe/stripe.ts";
import { fromStripeAmount } from "../wallet/money.ts";
import { readPlaceNames } from "./place-names.ts";

const PAGE = 50;
/** One slow account must not hold the page. */
const TIMEOUT_MS = 8_000;
const CURSOR = /^(self_live|self_test|acct_[A-Za-z0-9]+):(txn_[A-Za-z0-9_]+|end)(,(self_live|self_test|acct_[A-Za-z0-9]+):(txn_[A-Za-z0-9_]+|end))*$/;

export const isEntryCursor = (v: unknown): v is string => typeof v === "string" && v.length < 20_000 && CURSOR.test(v);

/** One Stripe account to read. `account` is null for Mesita's own. */
export type EntrySource = { key: string; stripe: StripeCall; livemode: boolean; account: string | null; name: string };

export type StripeEntry = {
  id: string;
  at: string;
  type: string;
  description: string | null;
  account: string;
  amount_cents: number;
  fee_cents: number;
  net_cents: number;
  currency: string;
  status: string;
  /** Test money, so a mixed list is never read as real. */
  test: boolean;
  url: string;
};

export type EntriesAnswer =
  | { state: "ok"; rows: StripeEntry[]; next: string | null; incomplete: string[]; unavailable: string[] }
  | { state: "stripe_error" };

const TYPES: Record<string, string> = {
  charge: "Charge",
  payment: "Charge",
  refund: "Refund",
  payment_refund: "Refund",
  application_fee: "Mesita's fee",
  application_fee_refund: "Mesita's fee returned",
  payout: "Payout",
  payout_cancel: "Payout returned",
  payout_failure: "Payout returned",
  stripe_fee: "Stripe's fee",
  transfer: "Transfer",
};

type Txn = Record<string, unknown>;

function typeWords(t: Txn): string {
  if (String(t.reporting_category ?? "").startsWith("dispute")) return "Dispute";
  const type = String(t.type ?? "");
  const words = TYPES[type] ?? type.replaceAll("_", " ");
  return words ? words[0].toUpperCase() + words.slice(1) : "Other";
}

export const dashboard = (livemode: boolean) => `https://dashboard.stripe.com${livemode ? "" : "/test"}`;

/** Where Stripe shows the entry. A place's is its account page in Connect:
 *  the platform cannot open a payment there by its address. */
function entryUrl(t: Txn, source: EntrySource): string {
  const base = dashboard(source.livemode);
  if (source.account) return `${base}/connect/accounts/${source.account}`;
  const obj = (t.source && typeof t.source === "object" ? t.source : {}) as Record<string, unknown>;
  const id = stripeObjectId(t.source) ?? "";
  if (id.startsWith("po_")) return `${base}/payouts/${id}`;
  const payment = stripeObjectId(obj.payment_intent) ?? (/^(ch|py|pi)_/.test(id) ? id : /^(re|pyr|du|dp)_/.test(id) ? stripeObjectId(obj.charge) : null);
  if (payment) return `${base}/payments/${payment}`;
  const account = id.startsWith("fee_") ? stripeObjectId(obj.account) : null;
  return account ? `${base}/connect/accounts/${account}` : `${base}/balance`;
}

function toEntry(t: Txn, source: EntrySource): StripeEntry {
  const currency = String(t.currency ?? "");
  const cents = (v: unknown) => fromStripeAmount(Number(v ?? 0), currency);
  return {
    id: String(t.id),
    at: new Date(Number(t.created ?? 0) * 1000).toISOString(),
    type: typeWords(t),
    description: typeof t.description === "string" && t.description.trim() ? t.description.trim() : null,
    account: source.name,
    amount_cents: cents(t.amount),
    fee_cents: cents(t.fee),
    net_cents: cents(t.net),
    currency: currency.toUpperCase(),
    status: String(t.status ?? ""),
    test: !source.livemode,
    url: entryUrl(t, source),
  };
}

/** Stripe will not let this key read the account: asking again changes nothing. */
const isDenied = (err: unknown) => err instanceof StripeError && (err.httpStatus === 401 || err.httpStatus === 403);

/** Fifty entries over every source, newest first. A source that did not answer
 *  is named in `incomplete` and asked again by `next`; one Stripe refuses is
 *  named in `unavailable` and dropped. None answering is `stripe_error`. */
export async function readEntries(sources: readonly EntrySource[], before: string | null): Promise<EntriesAnswer> {
  const shown = new Map<string, string>();
  for (const part of before?.split(",") ?? []) shown.set(...(part.split(":") as [string, string]));

  const asked = sources.filter((s) => shown.get(s.key) !== "end");
  const pages = await Promise.all(asked.map(async (source) => {
    const after = shown.get(source.key);
    try {
      const r = await source.stripe(
        "GET",
        "balance_transactions",
        { limit: PAGE, expand: ["data.source"], ...(after ? { starting_after: after } : {}) },
        { ...(source.account ? { stripeAccount: source.account } : {}), signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
      return { source, rows: ((r.data ?? []) as Txn[]).map((t) => toEntry(t, source)), more: r.has_more === true };
    } catch (err) {
      console.error("[admin-stripe-entries-list]", JSON.stringify({ source: source.key, error: errorMessage(err) }));
      return { source, rows: [], failed: isDenied(err) ? "denied" as const : "silent" as const };
    }
  }));
  const failed = pages.filter((p) => p.failed);
  if (asked.length > 0 && failed.length === asked.length) return { state: "stripe_error" };

  // The sort is stable, so each account keeps Stripe's own order on a tie.
  const all = pages.flatMap((p) => p.rows.map((row) => ({ row, key: p.source.key }))).sort((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at));
  const taken = all.slice(0, PAGE);
  for (const { row, key } of taken) shown.set(key, row.id);
  let more = false;
  for (const p of pages) {
    const { key } = p.source;
    if (p.failed === "silent") more = true;
    else if (p.failed === "denied") shown.set(key, "end");
    else if (p.more || all.filter((e) => e.key === key).length > taken.filter((e) => e.key === key).length) more = true;
    else shown.set(key, "end");
  }
  return {
    state: "ok",
    rows: taken.map((e) => e.row),
    // `more` with nothing shown cannot happen: some source answered, so it is
    // either in `shown` or at its end.
    next: more ? [...shown].map(([k, v]) => `${k}:${v}`).join(",") : null,
    incomplete: pages.filter((p) => p.failed === "silent").map((p) => p.source.name),
    unavailable: pages.filter((p) => p.failed === "denied").map((p) => p.source.name),
  };
}

/** Mesita's own account, once per universe in use (Premier and payments switch
 *  apart), then every account a place has or had. */
async function readSources(admin: SupabaseClient): Promise<EntrySource[]> {
  const paymentsLive = paymentsLivemode();
  const sources: EntrySource[] = [];
  for (const livemode of new Set([boostLivemode(), paymentsLive])) {
    const key = secretKeyFor(livemode);
    if (key) sources.push({ key: livemode ? "self_live" : "self_test", stripe: stripeClient(key), livemode, account: null, name: "Mesita" });
  }
  const key = paymentsStripeKey();
  if (!key) return sources;
  const [current, old] = await Promise.all([
    admin.from("place_payment_accounts").select("stripe_account_id, place_id").eq("livemode", paymentsLive),
    admin.from("place_payment_accounts_other").select("stripe_account_id, place_id").eq("livemode", paymentsLive).eq("status", "archived").neq("archive_reason", "not_finished"),
  ]);
  if (current.error) throw new Error(`accounts_read: ${current.error.message}`);
  if (old.error) throw new Error(`old_accounts_read: ${old.error.message}`);
  const placeOf = new Map<string, string>();
  for (const a of [...(old.data ?? []), ...(current.data ?? [])] as Array<{ stripe_account_id: string | null; place_id: string }>) {
    if (a.stripe_account_id) placeOf.set(a.stripe_account_id, a.place_id);
  }
  const names = await readPlaceNames(admin, "admin-stripe-entries-list", [...placeOf.values()]);
  const stripe = stripeClient(key);
  for (const [account, placeId] of placeOf) {
    sources.push({ key: account, stripe, livemode: paymentsLive, account, name: names.get(placeId) ?? placeId });
  }
  return sources;
}

/** ponytail: one Stripe call per account per page; store entries from the
 *  webhook once there are more than a few dozen accounts. */
export async function listStripeEntries(admin: SupabaseClient, before: string | null): Promise<Response> {
  try {
    const sources = await readSources(admin);
    if (sources.length === 0) return json({ ok: false, error: "Stripe's key is not set" }, 500);
    const answer = await readEntries(sources, before);
    if (answer.state === "stripe_error") return json({ ok: false, error: "Stripe did not answer" }, 502);
    const { state: _, ...page } = answer;
    return json({ ok: true, ...page, connect_url: `${dashboard(paymentsLivemode())}/connect/accounts/overview` });
  } catch (err) {
    console.error("[admin-stripe-entries-list]", errorMessage(err));
    return json({ ok: false, error: "Couldn't read Stripe's entries" }, 500);
  }
}
