// The raw Place States inputs (docs/places/place-states.md, MESITA-3586) for MANY places at
// once, for the admin console's tables (MESITA-3595). Business › Admin reads
// the same facts one place at a time through business-payments-get and
// -get-team; this reads them for a page of ids in one
// query per table, never one per place. The chips themselves are computed
// in the browser by @mesita/place-profile's moneyPlaceStates, the one
// calculation both apps share.
//
// Each group fails on its own: a failed read leaves that group null for the
// chunk ("?" on the table), never a false no.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { ACCOUNT_COLUMNS, type AccountRow, type AccountView, accountView } from "../business/payments.ts";
import { type PaymentKey, type PaymentSettings, SETTINGS_COLUMNS, settingsFromRow } from "../business/payments-settings.ts";
import { readCurrentTerms } from "../business/payments-terms.ts";
import { type StripeState, stripeStateOf } from "../business/payments-stripe-state.ts";
import { isLiveManager } from "../business/place-access.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "../business/commerce-accounts.ts";
import { errorMessage } from "../core/errors.ts";

/** What business-payments-get returns, minus what the table never
 *  shows (the contract text). */
type PaymentsFacts = {
  account: AccountView;
  settings: PaymentSettings;
  contract: { signed: boolean };
};

/** Owned (docs/places/place-states.md): an owner seat wins over a pending claim. */
export type OwnedState = "owned" | "pending" | "unclaimed";

export type PlaceStatesFacts = {
  /** `owned` = a live owner seat (MESITA-3158); `pending` = no owner, but a
   *  claim request Mesita has not decided (place_verification_requests,
   *  MESITA-3127); `unclaimed` = neither; null = a read it needs failed. */
  owned: OwnedState | null;
  /** Null = one of the payment reads failed. */
  payments: PaymentsFacts | null;
};

type PlaceStatesRead = {
  facts: Map<string, PlaceStatesFacts>;
  /** The admin console's three-value Stripe (MESITA-3395), from the same
   *  account read; absent for a place whose account read failed. */
  stripe: Map<string, StripeState>;
};

function fail(table: string, n: number, message: string) {
  console.error(`[place-states] ${table} read (${n} ids): ${message}`);
}

/** One query per table for `ids`. The caller chunks (ID_CHUNK): an `in`
 *  list rides in the URL. */
export async function readPlaceStatesFacts(
  admin: SupabaseClient,
  ids: string[],
  livemode: boolean,
  now: number = Date.now(),
): Promise<PlaceStatesRead> {
  const facts = new Map<string, PlaceStatesFacts>();
  const stripe = new Map<string, StripeState>();
  if (ids.length === 0) return { facts, stripe };

  const [accounts, settings, contracts, terms, managers, claims] = await Promise.all([
    admin.from("place_payment_accounts").select(ACCOUNT_COLUMNS).in("place_id", ids),
    admin.from("place_settings").select(`place_id, ${SETTINGS_COLUMNS}`).in("place_id", ids),
    // Signed only at the current terms version (MESITA-5134): a place signed
    // at an older one reads unsigned until it re-signs. The current version
    // is the newest stored row (MESITA-5709), read beside the signatures.
    admin.from("loyalty_cards_contracts").select(`place_id, terms_version, owner_current, ${OPEN_ACCOUNT}`)
      .in("place_id", ids).eq(OPEN_ACCOUNT_STATUS, "open").is("ended_at", null),
    readCurrentTerms(admin).then(
      (t) => ({ data: t, error: null }),
      (err: unknown) => ({ data: null, error: { message: errorMessage(err) } }),
    ),
    admin
      .from("place_members")
      .select("place_id, role, expires_at, revoked_at")
      .in("place_id", ids)
      .eq("role", "owner")
      .is("revoked_at", null),
    admin.from("place_verification_requests").select("place_id").in("place_id", ids).eq("status", "pending"),
  ]);

  const n = ids.length;
  for (const [name, res] of [
    ["place_payment_accounts", accounts],
    ["place_settings", settings],
    ["loyalty_cards_contracts", contracts],
    ["credit_account_terms", terms],
    ["place_members", managers],
    ["place_verification_requests", claims],
  ] as const) {
    if (res.error) fail(name, n, res.error.message);
  }

  const paymentsOk = !accounts.error && !settings.error && !contracts.error && !terms.error;

  const accountBy = new Map<string, AccountRow>();
  for (const r of (accounts.data ?? []) as unknown as AccountRow[]) accountBy.set(r.place_id, r);
  const settingsBy = new Map<string, Partial<Record<PaymentKey, unknown>>>();
  for (const r of (settings.data ?? []) as unknown as ({ place_id: string } & Record<string, unknown>)[]) {
    settingsBy.set(r.place_id, r as Partial<Record<PaymentKey, unknown>>);
  }
  const currentVersion = terms.data?.version;
  const signed = new Set(
    ((contracts.data ?? []) as { place_id: string; terms_version: string; owner_current?: boolean }[])
      // MESITA-7108: a former owner's signature is not the place's.
      .filter((r) => r.terms_version === currentVersion && r.owner_current !== false)
      .map((r) => r.place_id),
  );
  const owners = new Set<string>();
  for (const r of (managers.data ?? []) as { place_id: string; expires_at: string; revoked_at: string | null }[]) {
    if (isLiveManager(r, now)) owners.add(r.place_id);
  }
  const pendingClaims = new Set(((claims.data ?? []) as { place_id: string }[]).map((r) => r.place_id));
  const ownedOf = (id: string): OwnedState | null => {
    if (managers.error) return null;
    if (owners.has(id)) return "owned";
    if (claims.error) return null;
    return pendingClaims.has(id) ? "pending" : "unclaimed";
  };

  for (const id of ids) {
    const account = accountBy.get(id) ?? null;
    if (!accounts.error) stripe.set(id, stripeStateOf(account, livemode));
    facts.set(id, {
      owned: ownedOf(id),
      payments: paymentsOk
        ? {
          account: accountView(account, livemode),
          settings: settingsFromRow(settingsBy.get(id) ?? null),
          contract: { signed: signed.has(id) },
        }
        : null,
    });
  }
  return { facts, stripe };
}
