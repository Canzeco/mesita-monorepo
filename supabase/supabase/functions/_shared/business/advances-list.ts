// Activity › Funding (MESITA-7762): what Mesita paid a place ahead for a
// Mesita Capital purchase (special_advances), as Business reads it. Staff
// record it (admin-special-advance-record); nothing here moves money.
//
// Every one of the place's is listed, whatever the page's period: credit out
// of an old one may still be selling. A place that changed owner still
// honours that credit, so its new owner reads the row too, but none of its
// amounts: money paid to a former owner is theirs (MESITA-7108).
//
// WHO WAS PAID (MESITA-7767) is stored on the advance, `payee_owner_id`: the
// owner who held the place's Stripe account when staff recorded it. Only that
// owner, while still the owner, reads what was paid. Anyone else reads no
// amount at all: not the face and not the credit sold either, because the
// face is twice what was paid unless staff said otherwise.
//
// Reads only. The bank reference, the payee's Stripe account, the reason
// staff closed one and who recorded it are never selected.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { SpecialAdvanceStatus } from "../admin/special-advances.ts";
import { json } from "../core/http.ts";

/** One Mesita Capital purchase as the place reads it. `paid_cents`,
 *  `face_cents` and `sold_cents` are all null when it was paid to another
 *  owner than the place's owner now; `recorded_at` is when staff recorded
 *  it, never the bank's own date. */
type PlaceAdvance = {
  id: string;
  recorded_at: string;
  paid_cents: number | null;
  face_cents: number | null;
  sold_cents: number | null;
  currency: string;
  status: SpecialAdvanceStatus;
};

type AdvanceRow = { id: string; payee_owner_id: string | null; paid_cents: number; face_cents: number; sold_cents: number; currency: string; status: SpecialAdvanceStatus; created_at: string };

const COLUMNS = "id, payee_owner_id, paid_cents, face_cents, sold_cents, currency, status, created_at";

/** The rows as the place's owner now reads them: the amounts of the advances
 *  paid to them, and of no other. A place with no owner reads none. Pure. */
export function placeAdvances(advances: readonly AdvanceRow[], ownerId: string | null): PlaceAdvance[] {
  return advances.map((a) => {
    const theirs = ownerId !== null && a.payee_owner_id === ownerId;
    return {
      id: a.id,
      recorded_at: a.created_at,
      paid_cents: theirs ? a.paid_cents : null,
      face_cents: theirs ? a.face_cents : null,
      sold_cents: theirs ? a.sold_cents : null,
      currency: a.currency.toUpperCase(),
      status: a.status,
    };
  });
}

/** business-place-advances-list's answer, newest first. A failed read is a
 *  500 the page can retry, never an empty list. */
export async function listPlaceAdvances(admin: SupabaseClient, i: { placeId: string; livemode: boolean; timezone: string | null }): Promise<Response> {
  const failed = (what: string, message: string) => json({ ok: false, error: `${what}: ${message}` }, 500);
  const [owner, rows] = await Promise.all([
    admin.from("place_members").select("consumer_id")
      .eq("place_id", i.placeId).eq("role", "owner").is("revoked_at", null).maybeSingle(),
    admin.from("special_advances").select(COLUMNS).eq("place_id", i.placeId).eq("livemode", i.livemode)
      .order("created_at", { ascending: false }).order("id", { ascending: true }),
  ]);
  if (owner.error) return failed("place_members", owner.error.message);
  if (rows.error) return failed("special_advances", rows.error.message);
  const ownerId = (owner.data as { consumer_id: string } | null)?.consumer_id ?? null;
  return json({
    ok: true,
    timezone: i.timezone,
    advances: placeAdvances((rows.data ?? []) as AdvanceRow[], ownerId),
  });
}
