// Admin › Objects › Stripes (MESITA-7756), served by admin-stripes-list: every
// place's Stripe account in the payments mode now set, one row each. The
// account is the place's, not its Commerce account's, so a place reads once
// however many Commerce accounts it has had. Read-only.
//
// The rows are what Stripe last reported (place_payment_accounts is a mirror);
// this door never asks Stripe.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { chunked } from "../core/postgrest.ts";
import { type StripeStage, stripeStage } from "../business/payments.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";
import { readKeyset } from "./read-capped.ts";

type AccountRaw = {
  place_id: string;
  stripe_account_id: string;
  account_country: string | null;
  charges_enabled: boolean;
  details_submitted: boolean;
  payouts_enabled: boolean;
  requirements_due: string[] | null;
  disabled_reason: string | null;
  owner_confirmed: boolean;
  created_at: string;
};

type CommerceRaw = { place_id: string; number: number; status: string };

type Read<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

const ACCOUNT_SELECT =
  "place_id, stripe_account_id, account_country, charges_enabled, details_submitted, payouts_enabled, requirements_due, disabled_reason, owner_confirmed, created_at";

/** What needs someone first: an account Stripe stopped, then the ones an owner
 *  must act on, then the ones waiting on Stripe, then the ones that work. */
const ORDER: readonly StripeStage[] = [
  "restricted",
  "action_needed",
  "payouts_paused",
  "confirm",
  "onboarding",
  "in_review",
  "connected",
];

/** Pure: the rows as the page lists them. */
export function stripeRows(
  accounts: AccountRaw[],
  names: Map<string, string>,
  commerce: Map<string, string>,
) {
  return accounts
    .map((a) => {
      const due = a.requirements_due ?? [];
      return {
        placeId: a.place_id,
        place: names.get(a.place_id) ?? "Unnamed place",
        accountId: a.stripe_account_id,
        stage: stripeStage({ ...a, requirements_due: due }),
        // How many things Stripe asks for now.
        missing: due.length,
        chargesEnabled: a.charges_enabled,
        payoutsEnabled: a.payouts_enabled,
        country: a.account_country,
        createdAt: a.created_at,
        // The state of the place's newest Commerce account; null: it has none.
        commerce: commerce.get(a.place_id) ?? null,
      };
    })
    .sort((a, b) =>
      ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) ||
      b.createdAt.localeCompare(a.createdAt) ||
      a.placeId.localeCompare(b.placeId)
    );
}

export async function listStripes(admin: SupabaseClient): Promise<Response> {
  const livemode = paymentsLivemode();
  let accounts: AccountRaw[];
  try {
    // A key page at a time: no account past a cap goes missing.
    accounts = await readKeyset<AccountRaw>((after, limit) => {
      let q = admin.from("place_payment_accounts").select(ACCOUNT_SELECT).eq("livemode", livemode);
      if (after) q = q.gt("place_id", after.place_id);
      return q.order("place_id", { ascending: true }).limit(limit) as unknown as Read<AccountRaw>;
    });
  } catch (err) {
    return json({ ok: false, error: `place_payment_accounts: ${err instanceof Error ? err.message : String(err)}` }, 500);
  }

  const ids = accounts.map((a) => a.place_id);
  // The `in` lists ride in the URL: read them 100 ids at a time.
  const inChunks = async <T>(read: (chunk: string[]) => Read<T>) => {
    const parts = await Promise.all(chunked(ids, 100).map(read));
    const failed = parts.find((p) => p.error);
    return { data: parts.flatMap((p) => p.data ?? []), error: failed?.error ?? null };
  };
  type PlaceName = { id: string; name: string | null; google_name: string | null };
  const [placesRes, commerceRes] = await Promise.all([
    inChunks<PlaceName>((c) =>
      readPlaces(admin, "id, name, google_name", { raw: true }).in("id", c) as unknown as Read<PlaceName>
    ),
    inChunks<CommerceRaw>((c) =>
      admin.from("commerce_accounts").select("place_id, number, status").in("place_id", c) as unknown as Read<CommerceRaw>
    ),
  ]);
  if (placesRes.error) return json({ ok: false, error: `places: ${placesRes.error.message}` }, 500);
  if (commerceRes.error) return json({ ok: false, error: `commerce_accounts: ${commerceRes.error.message}` }, 500);

  const names = new Map<string, string>();
  for (const p of placesRes.data) {
    const name = (p.name ?? "").trim() || (p.google_name ?? "").trim();
    if (name) names.set(p.id, name);
  }
  // Oldest first, so the newest account of each place is the one that stays.
  const commerce = new Map(
    [...commerceRes.data].sort((a, b) => a.number - b.number).map((c) => [c.place_id, c.status]),
  );
  return json({ ok: true, test_mode: !livemode, stripes: stripeRows(accounts, names, commerce) });
}
