// Admin › Manage › Credit lines and its sidebar badge (MESITA-5409), served by
// admin-credit-lines-list (moved out of its index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { rate4 } from "../business/fx.ts";
import { readPlaces } from "../places/place-read.ts";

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
  const [profilesRes, roomRes] = ids.length
    ? await Promise.all([
      readPlaces(admin, "id, name, google_name", { raw: true }).in("id", ids),
      admin.rpc("place_credit_room_batch", { p_place_ids: ids, p_livemode: livemode }),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (profilesRes.error) return json({ ok: false, error: `place_profiles: ${profilesRes.error.message}` }, 500);
  if (roomRes.error) return json({ ok: false, error: `place_credit_room_batch: ${roomRes.error.message}` }, 500);
  const nameOf = new Map(((profilesRes.data ?? []) as { id: string; name: string | null; google_name: string | null }[])
    .map((p) => [p.id, p.name || p.google_name || ""]));
  const places = ((roomRes.data ?? []) as { place_id: string; currency: string; outstanding_cents: number; limit_cents: number | null }[])
    .map((p) => ({
      place_id: p.place_id,
      place_name: nameOf.get(p.place_id) ?? "",
      currency: p.currency.toUpperCase(),
      limit_cents: p.limit_cents === null ? null : Number(p.limit_cents),
      outstanding_cents: Number(p.outstanding_cents),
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
