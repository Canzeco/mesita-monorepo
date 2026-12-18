// Admin › Objects › Commerces (MESITA-7368), served by admin-commerces-list:
// every Commerce account, one row each, whatever its state. A place has one
// open at a time and keeps the ended ones, so a place with three accounts is
// three rows. Read-only.
//
// The Stripe connection is the place's, not the account's (one row of
// place_payment_accounts per place), so it rides only on the place's newest
// account and only in the payments mode now set.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { chunked } from "../core/postgrest.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";
import { readKeyset } from "./read-capped.ts";

type AccountRaw = {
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

type StripeRaw = {
  place_id: string;
  stripe_account_id: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
};

type Read<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

const ACCOUNT_SELECT =
  "id, place_id, number, status, opened_at, terminated_at, terminated_role, owed_cents, owed_currency, settled_at, not_recovered_at";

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
  let accounts: AccountRaw[];
  try {
    // A key page at a time: no account past a cap goes missing.
    accounts = await readKeyset<AccountRaw>((after, limit) => {
      let q = admin.from("commerce_accounts").select(ACCOUNT_SELECT);
      if (after) q = q.gt("id", after.id);
      return q.order("id", { ascending: true }).limit(limit) as unknown as Read<AccountRaw>;
    });
  } catch (err) {
    return json({ ok: false, error: `commerce_accounts: ${err instanceof Error ? err.message : String(err)}` }, 500);
  }

  const ids = [...new Set(accounts.map((a) => a.place_id))];
  // The `in` lists ride in the URL: read them 100 ids at a time.
  const inChunks = async <T>(read: (chunk: string[]) => Read<T>) => {
    const parts = await Promise.all(chunked(ids, 100).map(read));
    const failed = parts.find((p) => p.error);
    return { data: parts.flatMap((p) => p.data ?? []), error: failed?.error ?? null };
  };
  type PlaceName = { id: string; name: string | null; google_name: string | null };
  const [placesRes, stripeRes] = await Promise.all([
    inChunks<PlaceName>((c) =>
      readPlaces(admin, "id, name, google_name", { raw: true }).in("id", c) as unknown as Read<PlaceName>
    ),
    inChunks<StripeRaw>((c) =>
      admin.from("place_payment_accounts")
        .select("place_id, stripe_account_id, charges_enabled, payouts_enabled, details_submitted")
        .eq("livemode", livemode)
        .in("place_id", c) as unknown as Read<StripeRaw>
    ),
  ]);
  if (placesRes.error) return json({ ok: false, error: `places: ${placesRes.error.message}` }, 500);
  if (stripeRes.error) return json({ ok: false, error: `place_payment_accounts: ${stripeRes.error.message}` }, 500);

  const names = new Map<string, string>();
  for (const p of placesRes.data) {
    const name = (p.name ?? "").trim() || (p.google_name ?? "").trim();
    if (name) names.set(p.id, name);
  }
  const stripe = new Map(stripeRes.data.map((s) => [s.place_id, s]));
  return json({ ok: true, test_mode: !livemode, commerces: commerceRows(accounts, names, stripe) });
}
