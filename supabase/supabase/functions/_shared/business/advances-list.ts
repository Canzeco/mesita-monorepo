// Activity › Funding (MESITA-7762): what Mesita paid a place ahead for a
// Mesita Capital purchase (special_advances), as Business reads it. The money goes from
// Mesita's bank to the place's bank, never through the place's Stripe
// account, and staff record it (admin-special-advance-record).
//
// Every one of the place's is listed, whatever the page's period: credit out
// of an old one may still be selling. A place that changed owner still
// honours that credit, so its new owner reads the row too, but not the
// amount: money paid to a former owner is theirs (MESITA-7108).
//
// Reads only; nothing here moves money. The bank reference, the reason staff
// closed one and who recorded it are never selected.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { SpecialAdvanceStatus } from "../admin/special-advances.ts";
import { json } from "../core/http.ts";

/** One Mesita Capital purchase as the place reads it. `paid_cents` is null when it was
 *  recorded under a former owner's signature; `recorded_at` is when staff
 *  recorded it, never the bank's own date. */
type PlaceAdvance = {
  id: string;
  recorded_at: string;
  paid_cents: number | null;
  face_cents: number;
  sold_cents: number;
  currency: string;
  status: SpecialAdvanceStatus;
};

type AdvanceRow = Omit<PlaceAdvance, "recorded_at" | "paid_cents"> & { paid_cents: number; commerce_account_id: string; created_at: string };
type Signature = { commerce_account_id: string | null; signed_at: string; ended_at: string | null };

const COLUMNS = "id, commerce_account_id, paid_cents, face_cents, sold_cents, currency, status, created_at";

/** The rows as the owner whose signatures these are reads them. Pure. */
function placeAdvances(advances: readonly AdvanceRow[], signatures: readonly Signature[]): PlaceAdvance[] {
  const theirs = (a: AdvanceRow) =>
    signatures.some((s) =>
      s.commerce_account_id === a.commerce_account_id &&
      Date.parse(s.signed_at) <= Date.parse(a.created_at) &&
      (s.ended_at === null || Date.parse(s.ended_at) > Date.parse(a.created_at))
    );
  return advances.map((a) => ({
    id: a.id,
    recorded_at: a.created_at,
    paid_cents: theirs(a) ? a.paid_cents : null,
    face_cents: a.face_cents,
    sold_cents: a.sold_cents,
    currency: a.currency.toUpperCase(),
    status: a.status,
  }));
}

/** business-place-advances-list's answer, newest first. A failed read is a
 *  500 the page can retry, never an empty list. */
export async function listPlaceAdvances(admin: SupabaseClient, i: { placeId: string; livemode: boolean; timezone: string | null }): Promise<Response> {
  const failed = (what: string, message: string) => json({ ok: false, error: `${what}: ${message}` }, 500);
  const owner = await admin.from("place_members").select("consumer_id")
    .eq("place_id", i.placeId).eq("role", "owner").is("revoked_at", null).maybeSingle();
  if (owner.error) return failed("place_members", owner.error.message);
  const ownerId = (owner.data as { consumer_id: string } | null)?.consumer_id ?? null;
  const [rows, signatures] = await Promise.all([
    admin.from("special_advances").select(COLUMNS).eq("place_id", i.placeId).eq("livemode", i.livemode)
      .order("created_at", { ascending: false }).order("id", { ascending: true }),
    ownerId
      ? admin.from("loyalty_cards_contracts").select("commerce_account_id, signed_at, ended_at").eq("place_id", i.placeId).eq("owner_id", ownerId)
      : { data: [], error: null },
  ]);
  if (rows.error) return failed("special_advances", rows.error.message);
  if (signatures.error) return failed("loyalty_cards_contracts", signatures.error.message);
  return json({
    ok: true,
    timezone: i.timezone,
    advances: placeAdvances((rows.data ?? []) as AdvanceRow[], (signatures.data ?? []) as Signature[]),
  });
}
