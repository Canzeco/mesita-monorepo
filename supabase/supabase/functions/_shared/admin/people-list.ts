// Admin › Manage › Consumers and Managers (MESITA-5386): the two lists, served by
// admin-consumers-list and admin-members-list (moved out of their
// index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { consumerSelect, foldInstagram } from "../consumers/consumer-instagram.ts";
import { nonBlank } from "../core/input.ts";
import { effectivePlan, PLAN_COLUMNS } from "../consumers/guest-plan.ts";
import { boostLivemode } from "../integrations/stripe/stripe.ts";
import { afterNewest, authAccounts, authEmails, personName } from "./people.ts";
import { readKeyset } from "./read-capped.ts";
import { monthReservationsUsed } from "./reservations-list.ts";
import { monthlyReservationCap, MONTHLY_LIMIT_KEY, readCapOverride } from "../reservations/reservation-cap.ts";
import { DEFAULT_ZONE, zoneMonthStart } from "../core/local-time.ts";

const CONSUMER_SELECT =
  `id, code, full_name, first_name, last_name, phone, instagram_handle, instagram_verified_at, ${PLAN_COLUMNS}, is_test_guest, reservation_cap_override, deleted_at, created_at`;

type ConsumerRaw = {
  id: string;
  code: string | null;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  instagram_handle: string | null;
  instagram_verified_at: string | null;
  plan: string | null;
  plan_stripe_subscription: string | null;
  plan_paid_until: string | null;
  plan_livemode: boolean | null;
  is_test_guest: boolean | null;
  reservation_cap_override: number | null;
  deleted_at: string | null;
  created_at: string;
};

export async function listConsumers(admin: SupabaseClient): Promise<Response> {
  let rows: ConsumerRaw[];
  let managed: { id: string; consumer_id: string }[];
  let accounts: Awaited<ReturnType<typeof authAccounts>>;
  let used: Map<string, number>;
  let cap: number | null;
  try {
    [rows, managed, accounts, used, cap] = await Promise.all([
      readKeyset<ConsumerRaw>((after, limit) => {
        let q = admin.from("consumers").select(consumerSelect(CONSUMER_SELECT));
        if (after) q = q.or(afterNewest(after));
        return q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit) as unknown as PromiseLike<
          { data: ConsumerRaw[] | null; error: { message: string } | null }
        >;
      }),
      readKeyset<{ id: string; consumer_id: string }>((after, limit) => {
        let q = admin.from("place_members").select("id, consumer_id").is("revoked_at", null);
        if (after) q = q.gt("id", after.id);
        return q.order("id", { ascending: true }).limit(limit) as unknown as PromiseLike<
          { data: { id: string; consumer_id: string }[] | null; error: { message: string } | null }
        >;
      }),
      authAccounts(admin),
      monthReservationsUsed(admin, zoneMonthStart(new Date(), DEFAULT_ZONE).toISOString(), MONTHLY_LIMIT_KEY),
      monthlyReservationCap(admin, null),
    ]);
  } catch (err) {
    return json({ ok: false, error: `list_failed: ${err instanceof Error ? err.message : String(err)}` }, 500);
  }

  // The plan that applies now, not the stored column (MESITA-6203): a lapsed
  // subscription reads Free.
  const now = Date.now();
  const livemode = boostLivemode();
  const places = new Map<string, number>();
  for (const m of managed) places.set(m.consumer_id, (places.get(m.consumer_id) ?? 0) + 1);

  return json({
    ok: true,
    consumers: rows.map((raw) => foldInstagram(raw, CONSUMER_SELECT)).map((r) => ({
      id: r.id,
      name: personName(r),
      code: nonBlank(r.code),
      email: accounts.get(r.id)?.email ?? null,
      signIn: accounts.get(r.id)?.signIn ?? [],
      phone: nonBlank(r.phone),
      instagram: nonBlank(r.instagram_verified_at) ? nonBlank(r.instagram_handle) : null,
      plan: effectivePlan(r, now, livemode),
      managesPlaces: places.get(r.id) ?? 0,
      isTest: r.is_test_guest === true,
      // This month, Mexico City's: what the guest used and the most they may,
      // their own override first; null cap = the limit is switched off.
      reservationsUsed: used.get(r.id) ?? 0,
      reservationCap: readCapOverride(r.reservation_cap_override) ?? cap,
      closedAt: r.deleted_at,
      createdAt: r.created_at,
    })),
  });
}

type ManagerRaw = {
  id: string;
  place_id: string;
  consumer_id: string;
  role: string | null;
  method: string | null;
  verified_at: string | null;
  expires_at: string | null;
  created_at: string;
  consumers: { full_name: string | null; first_name: string | null; last_name: string | null; code: string | null; phone: string | null } | null;
  places: { name: string | null } | null;
};

const MANAGER_SELECT =
  "id, place_id, consumer_id, role, method, verified_at, expires_at, created_at, consumers(full_name, first_name, last_name, code, phone), places(name)";

export async function listManagers(admin: SupabaseClient): Promise<Response> {
  let rows: ManagerRaw[];
  let emails: Map<string, string>;
  try {
    rows = await readKeyset<ManagerRaw>((after, limit) => {
      let q = admin.from("place_members").select(MANAGER_SELECT).is("revoked_at", null);
      if (after) q = q.or(afterNewest(after));
      return q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit) as unknown as PromiseLike<
        { data: ManagerRaw[] | null; error: { message: string } | null }
      >;
    });
    // Only the managers' accounts: the read stops once each has been found.
    emails = await authEmails(admin, new Set(rows.map((r) => r.consumer_id)));
  } catch (err) {
    return json({ ok: false, error: `list_failed: ${err instanceof Error ? err.message : String(err)}` }, 500);
  }

  return json({
    ok: true,
    managers: rows.map((r) => ({
      id: r.id,
      consumerId: r.consumer_id,
      name: r.consumers ? personName(r.consumers) : "No name yet",
      code: nonBlank(r.consumers?.code),
      email: emails.get(r.consumer_id) ?? null,
      phone: nonBlank(r.consumers?.phone),
      placeId: r.place_id,
      place: nonBlank(r.places?.name) ?? "Unnamed place",
      role: nonBlank(r.role),
      method: nonBlank(r.method),
      verifiedAt: r.verified_at,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    })),
  });
}
