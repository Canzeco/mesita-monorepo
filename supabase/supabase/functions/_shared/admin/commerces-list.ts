// Admin › Objects › Partner Accounts, served by admin-commerces-list
// (MESITA-7368, MESITA-8171). `partners` is the page: one row per place
// (partner-accounts.ts). `commerces` is the answer the page read before, one
// row per account; it stays so a console still open from before the deploy
// keeps working. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { type AccountRaw, partnerRows, type StripeRaw } from "./partner-accounts.ts";
import { newestAccounts, readPartnerStandings } from "./partner-state.ts";
import { readKeyset, readPlaceDisplayNames } from "./read-capped.ts";

type Read<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

const ACCOUNT_SELECT =
  "id, place_id, number, status, opened_at, terminated_at, terminated_role, owed_cents, owed_currency, settled_at, not_recovered_at";
const STRIPE_SELECT =
  "place_id, stripe_account_id, account_country, charges_enabled, details_submitted, payouts_enabled, requirements_due, disabled_reason, owner_confirmed";

/** Pure: the rows as the page lists them, newest opening first. */
export function commerceRows(
  accounts: AccountRaw[],
  names: Map<string, string>,
  stripe: Map<string, StripeRaw>,
) {
  const newest = new Map<string, number>();
  const count = new Map<string, number>();
  for (const a of accounts) {
    newest.set(a.place_id, Math.max(newest.get(a.place_id) ?? 0, a.number));
    count.set(a.place_id, (count.get(a.place_id) ?? 0) + 1);
  }
  return [...accounts]
    .sort((a, b) => b.opened_at.localeCompare(a.opened_at) || b.id.localeCompare(a.id))
    .map((a) => {
      const s = newest.get(a.place_id) === a.number ? stripe.get(a.place_id) ?? null : null;
      return {
        id: a.id,
        placeId: a.place_id,
        place: names.get(a.place_id) ?? "Unnamed place",
        number: a.number,
        // How many accounts the place has had, this one included.
        of: count.get(a.place_id) ?? 1,
        status: a.status,
        openedAt: a.opened_at,
        terminatedAt: a.terminated_at,
        terminatedRole: a.terminated_role,
        settledAt: a.settled_at,
        notRecoveredAt: a.not_recovered_at,
        owedCents: a.owed_cents,
        owedCurrency: a.owed_currency ? a.owed_currency.toUpperCase() : null,
        stripe: s
          ? {
            accountId: s.stripe_account_id,
            chargesEnabled: s.charges_enabled,
            payoutsEnabled: s.payouts_enabled,
            detailsSubmitted: s.details_submitted,
          }
          : null,
      };
    });
}

export async function listCommerces(admin: SupabaseClient): Promise<Response> {
  const livemode = paymentsLivemode();
  try {
    // A key page at a time: no account past a cap goes missing.
    const [accounts, stripes] = await Promise.all([
      readKeyset<AccountRaw>((after, limit) => {
        let q = admin.from("commerce_accounts").select(ACCOUNT_SELECT);
        if (after) q = q.gt("id", after.id);
        return q.order("id", { ascending: true }).limit(limit) as unknown as Read<AccountRaw>;
      }).catch(named("commerce_accounts")),
      readKeyset<StripeRaw>((after, limit) => {
        let q = admin.from("place_payment_accounts").select(STRIPE_SELECT).eq("livemode", livemode);
        if (after) q = q.gt("place_id", after.place_id);
        return q.order("place_id", { ascending: true }).limit(limit) as unknown as Read<StripeRaw>;
      }).catch(named("place_payment_accounts")),
    ]);
    const ids = [...new Set([...accounts, ...stripes].map((a) => a.place_id))];
    const [names, standings] = await Promise.all([
      readPlaceDisplayNames(admin, ids),
      readPartnerStandings(admin, [...newestAccounts(accounts).values()], livemode),
    ]);
    if (names.error) throw new Error(`places: ${names.error.message}`);
    return json({
      ok: true,
      test_mode: !livemode,
      partners: partnerRows(accounts, stripes, names.data, standings),
      commerces: commerceRows(accounts, names.data, new Map(stripes.map((s) => [s.place_id, s]))),
    });
  } catch (err) {
    return json({ ok: false, error: errorMessage(err) }, 500);
  }
}

/** A failed read, with the table it was reading. */
const named = (table: string) => (err: unknown): never => {
  throw new Error(`${table}: ${errorMessage(err)}`);
};
