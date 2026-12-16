// PAYOUTS ACROSS ACCOUNTS (MESITA-7160). A place that changed its Stripe
// account, or ended a Commerce account, keeps every payout on its Payouts
// page: they are read live on each Stripe account the owner may read
// (place_payout_accounts) and merged, newest first, each one named.

import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { RowAccount } from "./activity-accounts.ts";
import { type Payout, readPayouts } from "./monitor.ts";

/** A Stripe account and the Commerce accounts it charged for, each since its
 *  first charge there, in order. */
export type PayoutAccount = {
  stripe_account_id: string;
  commerce: Array<{ id: string; number: number; since: string }>;
};

export type NamedPayout = Payout & { account: RowAccount };

const PAGE = 10;
const ONE = /^po_[A-Za-z0-9]+$/;
const SEVERAL = /^acct_[A-Za-z0-9]+:po_[A-Za-z0-9]+(,acct_[A-Za-z0-9]+:po_[A-Za-z0-9]+)*$/;

/** A page's cursor: the last payout shown, or with several Stripe accounts the
 *  last one shown of each ("acct_1:po_a,acct_2:po_b"). */
export function isPayoutCursor(v: unknown): v is string {
  return typeof v === "string" && (ONE.test(v) || SEVERAL.test(v));
}

/** Pure: the Commerce account a payout belongs to: the last one that had
 *  charged on its Stripe account when the payout was made. So what one account
 *  took stays its own after it ends, until the next one charges a card there. */
export function payoutAccount(account: PayoutAccount, created: string | null): RowAccount {
  const at = created ? Date.parse(created) : NaN;
  const served = account.commerce.filter((c) => Date.parse(c.since) <= at);
  const c = served[served.length - 1] ?? account.commerce[0] ?? null;
  return { id: c?.id ?? null, number: c?.number ?? null, stripe_account_id: account.stripe_account_id };
}

export type AllPayoutsAnswer =
  | { state: "ok"; payouts: NamedPayout[]; next: string | null; incomplete?: true }
  | { state: "no_account" }
  | { state: "stripe_error" };

/** Ten payouts over every account, newest first. An account Stripe does not
 *  answer for never takes the others off the page: the answer says
 *  `incomplete`. None answering is `stripe_error`. */
export async function readAllPayouts(
  stripe: StripeCall,
  accounts: PayoutAccount[],
  before: string | null,
  since: Date | null = null,
): Promise<AllPayoutsAnswer> {
  if (!accounts.length) return { state: "no_account" };
  const shown = new Map<string, string>();
  if (before && ONE.test(before)) shown.set(accounts[0].stripe_account_id, before);
  else for (const part of before?.split(",") ?? []) shown.set(...(part.split(":") as [string, string]));

  const pages = await Promise.all(accounts.map(async (account) => ({
    account,
    page: await readPayouts(stripe, account.stripe_account_id, shown.get(account.stripe_account_id) ?? null, since),
  })));
  const rows: NamedPayout[] = [];
  let more = false;
  let failed = 0;
  for (const { account, page } of pages) {
    if (page.state !== "ok") {
      failed++;
      continue;
    }
    if (page.next) more = true;
    rows.push(...page.payouts.map((p) => ({ ...p, account: payoutAccount(account, p.created) })));
  }
  if (failed === accounts.length) return { state: "stripe_error" };
  // Each account already answers newest first, and the sort keeps ties in order.
  if (accounts.length > 1) rows.sort((a, b) => Date.parse(b.created ?? "") - Date.parse(a.created ?? "") || 0);
  const payouts = rows.slice(0, PAGE);
  let next: string | null = null;
  if (payouts.length && (more || rows.length > PAGE)) {
    if (accounts.length === 1) next = payouts[payouts.length - 1].id;
    else {
      for (const p of payouts) shown.set(p.account.stripe_account_id as string, p.id);
      next = accounts.flatMap(({ stripe_account_id: a }) => (shown.has(a) ? [`${a}:${shown.get(a)}`] : [])).join(",");
    }
  }
  return { state: "ok", payouts, next, ...(failed ? { incomplete: true as const } : {}) };
}
