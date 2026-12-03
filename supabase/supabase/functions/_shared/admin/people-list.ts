// Admin › Manage › Consumers and Managers (MESITA-5386): the two lists, served by
// admin-web-list-consumers and admin-web-list-managers (moved out of their
// index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { nonBlank } from "../core/input.ts";
import { toPlan } from "../social/place-activity.ts";
import { authEmails, personName, readAllPages } from "./people.ts";

const CONSUMER_SELECT =
  "id, code, full_name, first_name, last_name, phone, instagram_handle, instagram_verified_at, plan, is_test_guest, created_at";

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
  is_test_guest: boolean | null;
  created_at: string;
};

export async function listConsumers(admin: SupabaseClient): Promise<Response> {
  let rows: ConsumerRaw[];
  let managed: { consumer_id: string }[];
  let emails: Map<string, string>;
  try {
    [rows, managed, emails] = await Promise.all([
      readAllPages<ConsumerRaw>((from, to) =>
        admin.from("consumers").select(CONSUMER_SELECT).is("deleted_at", null)
          .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as PromiseLike<
            { data: ConsumerRaw[] | null; error: { message: string } | null }
          >
      ),
      readAllPages<{ consumer_id: string }>((from, to) =>
        admin.from("place_managers").select("consumer_id").is("revoked_at", null).order("id").range(from, to)
      ),
      authEmails(admin),
    ]);
  } catch (err) {
    return json({ ok: false, error: `list_failed: ${err instanceof Error ? err.message : String(err)}` }, 500);
  }

  const places = new Map<string, number>();
  for (const m of managed) places.set(m.consumer_id, (places.get(m.consumer_id) ?? 0) + 1);

  return json({
    ok: true,
    consumers: rows.map((r) => ({
      id: r.id,
      name: personName(r),
      code: nonBlank(r.code),
      email: emails.get(r.id) ?? null,
      phone: nonBlank(r.phone),
      instagram: nonBlank(r.instagram_verified_at) ? nonBlank(r.instagram_handle) : null,
      plan: toPlan(r.plan),
      managesPlaces: places.get(r.id) ?? 0,
      isTest: r.is_test_guest === true,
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
  places: { place_profiles: { name: string | null; google_name: string | null } | null } | null;
};

const MANAGER_SELECT =
  "id, place_id, consumer_id, role, method, verified_at, expires_at, created_at, consumers(full_name, first_name, last_name, code, phone), places(place_profiles(name, google_name))";

export async function listManagers(admin: SupabaseClient): Promise<Response> {
  let rows: ManagerRaw[];
  let emails: Map<string, string>;
  try {
    [rows, emails] = await Promise.all([
      readAllPages<ManagerRaw>((from, to) =>
        admin.from("place_managers").select(MANAGER_SELECT).is("revoked_at", null)
          .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as PromiseLike<
            { data: ManagerRaw[] | null; error: { message: string } | null }
          >
      ),
      authEmails(admin),
    ]);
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
      place: nonBlank(r.places?.place_profiles?.name) ?? nonBlank(r.places?.place_profiles?.google_name) ?? "Unnamed place",
      role: nonBlank(r.role),
      method: nonBlank(r.method),
      verifiedAt: r.verified_at,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    })),
  });
}
