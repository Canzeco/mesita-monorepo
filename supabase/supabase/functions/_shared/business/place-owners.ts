// Who runs a place and who asked to: the owners and requests roster the
// staff screens and the Business team page read (MESITA-7866, split from
// place-access.ts, which keeps only the gate). It opens no door.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { businessNames } from "./business-profile.ts";
import { consumerSelect, foldInstagram } from "../consumers/consumer-instagram.ts";
import type { PendingRequestView } from "./pending-verification.ts";
import { isLiveManager, MANAGER_COLUMNS, type ManagerRow } from "./place-access.ts";

export type OwnerView = {
  id: string;
  consumer_id: string;
  name: string | null;
  phone: string | null;
  instagram_handle: string | null;
  member_number: string | null;
  method: ManagerRow["method"];
  role: ManagerRow["role"];
  verified_at: string;
  expires_at: string;
  live: boolean;
};

/** One pending request with the guest's own facts; its shape lives in
 *  pending-verification.ts, the one the admin console imports (MESITA-5909). */
export type { PendingRequestView };

type ConsumerFacts = {
  id: string;
  phone: string | null;
  instagram_handle: string | null;
  code: string | null;
};

async function consumerFacts(admin: SupabaseClient, ids: string[]): Promise<Map<string, ConsumerFacts>> {
  const out = new Map<string, ConsumerFacts>();
  if (ids.length === 0) return out;
  const cols = "id, phone, instagram_handle, code";
  const { data, error } = await admin
    .from("consumers")
    .select(consumerSelect(cols))
    .in("id", [...new Set(ids)]);
  if (error) {
    console.error("[place-access] consumers:", error.message);
    return out;
  }
  for (const raw of (data ?? []) as unknown as Record<string, unknown>[]) {
    const row = foldInstagram(raw, cols) as unknown as ConsumerFacts;
    out.set(row.id, row);
  }
  return out;
}


/** One person's "First Last" for an invite email (MESITA-6944), else null.
 *  A failed read is logged and answers null. */
export async function personName(admin: SupabaseClient, consumerId: string): Promise<string | null> {
  // The Business face (MESITA-7576), never the guest profile's name.
  return (await businessNames(admin, [consumerId])).get(consumerId) ?? null;
}

/** Who runs a place and who asked to (staff only). A failed read answers
 *  `{ error }`: an empty list would read as "no owners, nothing pending". */
export async function listPlaceOwners(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ owners: OwnerView[]; pending: PendingRequestView[] } | { error: string }> {
  const [rows, reqs] = await Promise.all([
    admin.from("place_members").select(MANAGER_COLUMNS).eq("place_id", placeId).is("revoked_at", null)
      .order("verified_at", { ascending: false }),
    admin.from("place_verification_requests")
      .select("id, place_id, consumer_id, name, role, contact, note, created_at")
      .eq("place_id", placeId).eq("status", "pending").order("created_at", { ascending: true }),
  ]);
  if (rows.error) {
    console.error("[place-access] place_members:", rows.error.message);
    return { error: rows.error.message };
  }
  if (reqs.error) {
    console.error("[place-access] place_verification_requests:", reqs.error.message);
    return { error: reqs.error.message };
  }
  return await shapeOwners(
    admin,
    (rows.data ?? []) as ManagerRow[],
    (reqs.data ?? []) as Omit<PendingRequestView, "phone" | "instagram_handle" | "member_number">[],
  );
}

export async function shapeOwners(
  admin: SupabaseClient,
  rows: ManagerRow[],
  reqs: Omit<PendingRequestView, "phone" | "instagram_handle" | "member_number">[],
): Promise<{ owners: OwnerView[]; pending: PendingRequestView[] }> {
  // A member's name is their Business face (MESITA-7576: only sign-in is
  // shared with the guest app), else null and the team shows the email. The
  // claim facts below (phone, Instagram, member number) are the guest app's:
  // a claim is made there.
  const [facts, names] = await Promise.all([
    consumerFacts(admin, [...rows.map((r) => r.consumer_id), ...reqs.map((r) => r.consumer_id)]),
    businessNames(admin, rows.map((r) => r.consumer_id)),
  ]);
  const now = Date.now();
  return {
    owners: rows.map((r) => {
      const c = facts.get(r.consumer_id);
      return {
        id: r.id,
        consumer_id: r.consumer_id,
        name: names.get(r.consumer_id) ?? null,
        phone: c?.phone ?? null,
        instagram_handle: c?.instagram_handle ?? null,
        member_number: c?.code ?? null,
        method: r.method,
        role: r.role,
        verified_at: r.verified_at,
        expires_at: r.expires_at,
        live: isLiveManager(r, now),
      };
    }),
    pending: reqs.map((r) => {
      const c = facts.get(r.consumer_id);
      return {
        ...r,
        phone: c?.phone ?? null,
        instagram_handle: c?.instagram_handle ?? null,
        member_number: c?.code ?? null,
      };
    }),
  };
}
