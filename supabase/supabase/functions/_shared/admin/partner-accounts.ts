// Admin › Objects › Partner Accounts (MESITA-8171): one row per place that has
// a Partner account, a Stripe account in the payments mode now set, or both.
// The row carries the place's newest account and its state, the ended ones as
// its history, and what Stripe last reported (place_payment_accounts is a
// mirror; this door never asks Stripe). Pure: commerces-list.ts reads.

import { type StripeStage, stripeStage } from "../business/payments.ts";
import { newestAccounts, type PartnerStanding } from "./partner-state.ts";

export type AccountRaw = {
  id: string;
  place_id: string;
  number: number;
  status: string;
  opened_at: string;
  terminated_at: string | null;
  terminated_role: string | null;
  owed_cents: number | null;
  owed_currency: string | null;
  settled_at: string | null;
  not_recovered_at: string | null;
};

export type StripeRaw = {
  place_id: string;
  stripe_account_id: string;
  account_country: string | null;
  charges_enabled: boolean;
  details_submitted: boolean;
  payouts_enabled: boolean;
  requirements_due: string[] | null;
  disabled_reason: string | null;
  owner_confirmed: boolean;
};

const accountView = (a: AccountRaw) => ({
  id: a.id,
  number: a.number,
  status: a.status,
  openedAt: a.opened_at,
  terminatedAt: a.terminated_at,
  terminatedRole: a.terminated_role,
  settledAt: a.settled_at,
  notRecoveredAt: a.not_recovered_at,
  owedCents: a.owed_cents,
  owedCurrency: a.owed_currency ? a.owed_currency.toUpperCase() : null,
});

const stripeView = (s: StripeRaw) => ({
  accountId: s.stripe_account_id,
  stage: stripeStage({ ...s, requirements_due: s.requirements_due ?? [] }),
  // How many things Stripe asks for now.
  missing: (s.requirements_due ?? []).length,
  country: s.account_country,
});

/** What needs someone first: 0 stopped or owing, 1 Stripe or a new owner
 *  must act, 2 on its way, 3 works, 4 over. An ended account's Stripe side
 *  no longer matters. */
function rank(standing: PartnerStanding | null, notRecovered: boolean, stage: StripeStage | null): number {
  const state = standing?.state ?? null;
  if (state === "settled" || notRecovered) return 4;
  if (state === "clearing") return 2;
  if (state === "payment_due" || state === "in_collection" || stage === "restricted") return 0;
  if (state === "paused" && standing?.pausedBy !== "switched_off") return 0;
  if (stage === "action_needed" || stage === "payouts_paused" || stage === "confirm") return 1;
  return state === "selling" ? 3 : 2;
}

/** The rows as the page lists them, the ones that need someone first, then by name. */
export function partnerRows(
  accounts: AccountRaw[],
  stripes: StripeRaw[],
  names: Map<string, string>,
  standings: Map<string, PartnerStanding>,
) {
  const newest = newestAccounts(accounts);
  const stripeOf = new Map(stripes.map((s) => [s.place_id, s]));
  return [...new Set([...newest.keys(), ...stripeOf.keys()])]
    .map((placeId) => {
      const last = newest.get(placeId);
      const s = stripeOf.get(placeId);
      const standing = standings.get(placeId) ?? null;
      const stripe = s ? stripeView(s) : null;
      return {
        at: rank(standing, !!last?.not_recovered_at, stripe?.stage ?? null),
        row: {
          placeId,
          place: names.get(placeId) ?? "Unnamed place",
          // Null: the place has a Stripe account and no Partner account.
          state: standing?.state ?? null,
          pausedBy: standing?.pausedBy ?? null,
          account: last ? accountView(last) : null,
          // The accounts before it, newest first.
          history: accounts.filter((a) => a.place_id === placeId && a.id !== last?.id).sort((a, b) => b.number - a.number).map(accountView),
          stripe,
        },
      };
    })
    .sort((a, b) => a.at - b.at || a.row.place.localeCompare(b.row.place) || a.row.placeId.localeCompare(b.row.placeId))
    .map((r) => r.row);
}
