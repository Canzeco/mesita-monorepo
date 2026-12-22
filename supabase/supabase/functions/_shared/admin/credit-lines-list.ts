// Admin › Manage › Credit lines and its sidebar badge (MESITA-5409), served by
// admin-credit-lines-list (moved out of its index.ts, MESITA-5448).
//
// MESITA-7712: one kind a read, standard unless asked: the lines, the count
// that waits and each place's limit are that kind's (admin_credit_lines(mode,
// kind); the limit under All places stays the balance limit). Each line
// carries its `kind`.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { chunked } from "../core/postgrest.ts";
import { readKeyset } from "./read-capped.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { rate4 } from "../business/fx.ts";
import { readPlaces } from "../places/place-read.ts";
import { ADMIN_OFFERS_COLUMNS, adminOffersView } from "../business/admin-offers.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "../business/commerce-accounts.ts";
import type { CapacityKind } from "../business/credit-lines.ts";
import { type AdminDebtPayment, readAdminDebtPayment } from "../business/commerce-debt.ts";

/** Mesita's two switches on one place (MESITA-5724), as All places shows
 *  them: the flags and the stamp of the last write to either, with the
 *  writer's email (null when the account is gone or nothing was written). */
type PlaceOffersRow = {
  vouchers_off: boolean;
  pay_off: boolean;
  by_email: string | null;
  at: string | null;
  note: string | null;
};

/** Pure: a place_settings row (or none) and the writers' emails as the row's
 *  switches. A place with no settings row sells as its owner set it. */
function placeOffersRow(placeId: string, row: Record<string, unknown> | null, emailOf: Map<string, string>): PlaceOffersRow {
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
type PlaceClosedRow = { at: string; by_email: string | null; note: string | null };

/** Pure: the places row's closed stamp, or null for an open place. */
export function placeClosedRow(row: Record<string, unknown> | null, emailOf: Map<string, string>): PlaceClosedRow | null {
  if (!row || typeof row.closed_at !== "string") return null;
  return {
    at: row.closed_at,
    by_email: typeof row.closed_by === "string" ? emailOf.get(row.closed_by) ?? null : null,
    note: typeof row.closed_note === "string" ? row.closed_note : null,
  };
}

/** The place's newest Commerce account (MESITA-7123), as All places shows it. */
type PlaceCommerceAccount = {
  id: string;
  number: number;
  status: string;
  /** What it owes since it ended (MESITA-7124); null while open. */
  owed_cents: number | null;
  owed_currency: string | null;
  terminated_at: string | null;
  /** Staff said the debt could not be recovered (MESITA-7180). */
  not_recovered_at: string | null;
  /** The payment of that debt (MESITA-7128); null for none. */
  debt_payment: AdminDebtPayment | null;
};

type Line = { status: string; signed_at: string; fx_rate: string | number | null; commerce_account_status?: string; [k: string]: unknown };

export async function listCreditLines(admin: SupabaseClient, input: { pendingOnly: boolean; kind?: CapacityKind }): Promise<Response> {
  const livemode = paymentsLivemode();
  const kind: CapacityKind = input.kind ?? "standard";

  if (input.pendingOnly) {
    // A count and the oldest one row: no list to cap (MESITA-6203).
    const [countRes, oldestRes] = await Promise.all([
      admin.from("place_credit_lines").select(`id, ${OPEN_ACCOUNT}`, { count: "exact", head: true }).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("kind", kind).eq("status", "pending"),
      admin.from("place_credit_lines").select(`signed_at, ${OPEN_ACCOUNT}`).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("kind", kind).eq("status", "pending").order("signed_at", { ascending: true }).limit(1),
    ]);
    if (countRes.error) return json({ ok: false, error: `place_credit_lines: ${countRes.error.message}` }, 500);
    if (oldestRes.error) return json({ ok: false, error: `place_credit_lines: ${oldestRes.error.message}` }, 500);
    const oldest = ((oldestRes.data ?? []) as { signed_at: string }[])[0]?.signed_at ?? null;
    return json({ ok: true, test_mode: !livemode, kind, pending: { count: countRes.count ?? 0, oldest_signed_at: oldest } });
  }

  // Every account, a key page at a time: no place past a cap goes missing.
  const [linesRes, canTerminate, accounts] = await Promise.all([
    // The one-argument form is the standard list; a special read names its kind.
    admin.rpc("admin_credit_lines", kind === "special" ? { p_livemode: livemode, p_kind: kind } : { p_livemode: livemode }),
    // MESITA-7124: whether All places offers Terminate.
    flagOn(admin, "commerce_terminate"),
    readKeyset<{ place_id: string }>((after, limit) => {
      let q = admin.from("place_payment_accounts").select("place_id").eq("livemode", livemode);
      if (after) q = q.gt("place_id", after.place_id);
      return q.order("place_id", { ascending: true }).limit(limit) as unknown as PromiseLike<{ data: { place_id: string }[] | null; error: { message: string } | null }>;
    }).then((data) => ({ data, error: null }), (e: unknown) => ({ data: null, error: { message: e instanceof Error ? e.message : String(e) } })),
  ]);
  if (linesRes.error) return json({ ok: false, error: `admin_credit_lines: ${linesRes.error.message}` }, 500);
  if (accounts.error) return json({ ok: false, error: `place_payment_accounts: ${accounts.error.message}` }, 500);
  const lines = (((linesRes.data ?? {}) as { lines?: Line[] }).lines ?? [])
    // Stored lower case (MESITA-6213); the console reads ISO upper case.
    .map((l) => ({
      ...l,
      currency: String(l.currency).toUpperCase(),
      place_currency: String(l.place_currency).toUpperCase(),
      fx_rate: l.fx_rate === null ? null : rate4(String(l.fx_rate)),
    }));
  const pending = lines.filter((l) => l.status === "pending" && (l.commerce_account_status ?? "open") === "open").sort((a, b) => a.signed_at.localeCompare(b.signed_at));
  const ids = (accounts.data ?? []).map((a) => a.place_id);
  // The "All places" tab and Grant's picker: every place with a Stripe
  // account in this mode, with its limit and outstanding in one batched read.
  // MESITA-5724: and Mesita's two switches per place (place_settings, set
  // by admin-place-offers-set), so the tab shows them as stored.
  // MESITA-5735: and the closed stamp (places.closed_*, MESITA-5579).
  // The `in` lists ride in the URL: read them 100 ids at a time.
  const inChunks = async <T>(read: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
    const parts = await Promise.all(chunked(ids, 100).map(read));
    const failed = parts.find((p) => p.error);
    return { data: parts.flatMap((p) => p.data ?? []), error: failed?.error ?? null };
  };
  const [profilesRes, roomRes, offersRes, closedRes, commerceRes] = ids.length
    ? await Promise.all([
      inChunks((c) => readPlaces(admin, "id, name, google_name", { raw: true }).in("id", c)),
      admin.rpc("place_credit_room_batch", { p_place_ids: ids, p_livemode: livemode }),
      inChunks((c) => admin.from("place_settings").select(`place_id, ${ADMIN_OFFERS_COLUMNS}`).in("place_id", c)),
      inChunks((c) => readPlaces(admin, "id, closed_at, closed_by, closed_note", { raw: true }).in("id", c).not("closed_at", "is", null)),
      inChunks((c) => admin.from("commerce_accounts").select("id, place_id, number, status, owed_cents, owed_currency, terminated_at, not_recovered_at").in("place_id", c)),
    ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  if (profilesRes.error) return json({ ok: false, error: `places: ${profilesRes.error.message}` }, 500);
  if (roomRes.error) return json({ ok: false, error: `place_credit_room_batch: ${roomRes.error.message}` }, 500);
  if (offersRes.error) return json({ ok: false, error: `place_settings: ${offersRes.error.message}` }, 500);
  if (closedRes.error) return json({ ok: false, error: `places: ${closedRes.error.message}` }, 500);
  if (commerceRes.error) return json({ ok: false, error: `commerce_accounts: ${commerceRes.error.message}` }, 500);
  const commerceOf = new Map<string, PlaceCommerceAccount>();
  for (const a of (commerceRes.data ?? []) as ({ place_id: string } & PlaceCommerceAccount)[]) {
    if (a.number > (commerceOf.get(a.place_id)?.number ?? 0)) {
      commerceOf.set(a.place_id, {
        id: a.id,
        number: a.number,
        status: a.status,
        owed_cents: a.owed_cents === null ? null : Number(a.owed_cents),
        owed_currency: a.owed_currency?.toUpperCase() ?? null,
        terminated_at: a.terminated_at,
        not_recovered_at: a.not_recovered_at,
        debt_payment: null,
      });
    }
  }
  // One read per ended account: ending one is rare.
  await Promise.all([...commerceOf.values()].filter((a) => a.status !== "open").map(async (a) => {
    a.debt_payment = await readAdminDebtPayment(admin, a.id, a.owed_currency ?? "");
  }));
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
      commerce_account: commerceOf.get(p.place_id) ?? null,
      closed: placeClosedRow(closedOf.get(p.place_id) ?? null, emailOf),
    }))
    .sort((a, b) => a.place_name.localeCompare(b.place_name));
  return json({
    ok: true,
    test_mode: !livemode,
    kind,
    can_terminate: canTerminate,
    pending: { count: pending.length, oldest_signed_at: pending[0]?.signed_at ?? null },
    lines,
    places,
  });
}
