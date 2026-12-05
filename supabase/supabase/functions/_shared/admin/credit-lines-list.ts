// Admin › Manage › Credit lines and its sidebar badge (MESITA-5409), served by
// admin-credit-lines-list (moved out of its index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { rate4 } from "../business/fx.ts";
import { readPlaces } from "../places/place-read.ts";
import { ADMIN_OFFERS_COLUMNS, adminOffersView } from "../business/admin-offers.ts";

/** Mesita's two switches on one place (MESITA-5724), as All places shows
 *  them: the flags and the stamp of the last write to either, with the
 *  writer's email (null when the account is gone or nothing was written). */
export type PlaceOffersRow = {
  vouchers_off: boolean;
  pay_off: boolean;
  by_email: string | null;
  at: string | null;
  note: string | null;
};

/** Pure: a place_settings row (or none) and the writers' emails as the row's
 *  switches. A place with no settings row sells as its owner set it. */
export function placeOffersRow(placeId: string, row: Record<string, unknown> | null, emailOf: Map<string, string>): PlaceOffersRow {
  const v = adminOffersView(placeId, row);
  return {
    vouchers_off: v.admin_vouchers_off,
    pay_off: v.admin_pay_off,
    by_email: v.by ? emailOf.get(v.by) ?? null : null,
    at: v.at,
    note: v.note,
  };
}

/** A closed place (MESITA-5579) as All places shows it (MESITA-5735): when,
 *  the closer's email (null when the account is gone) and the note. */
export type PlaceClosedRow = { at: string; by_email: string | null; note: string | null };

/** Pure: the places row's closed stamp, or null for an open place. */
export function placeClosedRow(row: Record<string, unknown> | null, emailOf: Map<string, string>): PlaceClosedRow | null {
  if (!row || typeof row.closed_at !== "string") return null;
  return {
    at: row.closed_at,
    by_email: typeof row.closed_by === "string" ? emailOf.get(row.closed_by) ?? null : null,
    note: typeof row.closed_note === "string" ? row.closed_note : null,
  };
}

type Line = { status: string; signed_at: string; fx_rate: string | number | null; [k: string]: unknown };

export async function listCreditLines(admin: SupabaseClient, input: { pendingOnly: boolean }): Promise<Response> {
  const livemode = paymentsLivemode();

  if (input.pendingOnly) {
    const { data, error } = await admin.from("place_credit_lines").select("signed_at")
      .eq("livemode", livemode).eq("status", "pending").order("signed_at", { ascending: true });
    if (error) return json({ ok: false, error: `place_credit_lines: ${error.message}` }, 500);
    const rows = (data ?? []) as { signed_at: string }[];
    return json({ ok: true, test_mode: !livemode, pending: { count: rows.length, oldest_signed_at: rows[0]?.signed_at ?? null } });
  }

  const [linesRes, accountsRes] = await Promise.all([
    admin.rpc("admin_credit_lines", { p_livemode: livemode }),
    admin.from("place_payment_accounts").select("place_id").eq("livemode", livemode).limit(500),
  ]);
  if (linesRes.error) return json({ ok: false, error: `admin_credit_lines: ${linesRes.error.message}` }, 500);
  if (accountsRes.error) return json({ ok: false, error: `place_payment_accounts: ${accountsRes.error.message}` }, 500);
  const lines = (((linesRes.data ?? {}) as { lines?: Line[] }).lines ?? [])
    .map((l) => ({ ...l, fx_rate: l.fx_rate === null ? null : rate4(String(l.fx_rate)) }));
  const pending = lines.filter((l) => l.status === "pending").sort((a, b) => a.signed_at.localeCompare(b.signed_at));
  const ids = ((accountsRes.data ?? []) as { place_id: string }[]).map((a) => a.place_id);
  // The "All places" tab and Grant's picker: every place with a Stripe
  // account in this mode, with its limit and outstanding in one batched read.
  // MESITA-5724: and Mesita's two switches per place (place_settings, set
  // by admin-place-offers-set), so the tab shows them as stored.
  // MESITA-5735: and the closed stamp (places.closed_*, MESITA-5579).
  const [profilesRes, roomRes, offersRes, closedRes] = ids.length
    ? await Promise.all([
      readPlaces(admin, "id, name, google_name", { raw: true }).in("id", ids),
      admin.rpc("place_credit_room_batch", { p_place_ids: ids, p_livemode: livemode }),
      admin.from("place_settings").select(`place_id, ${ADMIN_OFFERS_COLUMNS}`).in("place_id", ids),
      readPlaces(admin, "id, closed_at, closed_by, closed_note", { raw: true }).in("id", ids).not("closed_at", "is", null),
    ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  if (profilesRes.error) return json({ ok: false, error: `place_profiles: ${profilesRes.error.message}` }, 500);
  if (roomRes.error) return json({ ok: false, error: `place_credit_room_batch: ${roomRes.error.message}` }, 500);
  if (offersRes.error) return json({ ok: false, error: `place_settings: ${offersRes.error.message}` }, 500);
  if (closedRes.error) return json({ ok: false, error: `places: ${closedRes.error.message}` }, 500);
  const offersOf = new Map(((offersRes.data ?? []) as Record<string, unknown>[]).map((r) => [String(r.place_id), r]));
  const closedOf = new Map(((closedRes.data ?? []) as Record<string, unknown>[]).map((r) => [String(r.id), r]));
  // The writers are a handful of staff accounts: one auth read each.
  const writers = [...new Set([
    ...[...offersOf.values()].map((r) => r.admin_offers_by),
    ...[...closedOf.values()].map((r) => r.closed_by),
  ].filter((v): v is string => typeof v === "string"))];
  const emailOf = new Map<string, string>();
  await Promise.all(writers.map(async (id) => {
    const { data } = await admin.auth.admin.getUserById(id);
    if (data?.user?.email) emailOf.set(id, data.user.email);
  }));
  const nameOf = new Map(((profilesRes.data ?? []) as { id: string; name: string | null; google_name: string | null }[])
    .map((p) => [p.id, p.name || p.google_name || ""]));
  const places = ((roomRes.data ?? []) as { place_id: string; currency: string; outstanding_cents: number; limit_cents: number | null }[])
    .map((p) => ({
      place_id: p.place_id,
      place_name: nameOf.get(p.place_id) ?? "",
      currency: p.currency.toUpperCase(),
      limit_cents: p.limit_cents === null ? null : Number(p.limit_cents),
      outstanding_cents: Number(p.outstanding_cents),
      offers: placeOffersRow(p.place_id, offersOf.get(p.place_id) ?? null, emailOf),
      closed: placeClosedRow(closedOf.get(p.place_id) ?? null, emailOf),
    }))
    .sort((a, b) => a.place_name.localeCompare(b.place_name));
  return json({
    ok: true,
    test_mode: !livemode,
    pending: { count: pending.length, oldest_signed_at: pending[0]?.signed_at ?? null },
    lines,
    places,
  });
}
