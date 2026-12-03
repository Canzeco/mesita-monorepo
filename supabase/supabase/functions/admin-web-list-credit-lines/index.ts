// Supabase Edge Function — admin-web-list-credit-lines
//
// MESITA-5409: Admin › Manage › Credit lines, and its sidebar badge. Every
// credit line in this server's Stripe mode, pending first, each with its
// place's risk signals (account age, Stripe charging, current limit,
// outstanding, 30-day voucher sales, 90-day refunds and disputes) from one
// query (admin_credit_lines). Also the places Grant credit line can target:
// every place with a Stripe account (name, currency, limit, outstanding).
// super_admins only.
//
// Body: { status?: "pending" }  pending = the badge's read: the summary only
// Response: { ok: true, test_mode, pending: { count, oldest_signed_at },
//             lines?: [...], places?: [{ place_id, place_name, currency, limit_cents, outstanding_cents }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { rate4 } from "../_shared/business/fx.ts";

type Line = { status: string; signed_at: string; fx_rate: string | number | null; [k: string]: unknown };

serveJson("admin-web-list-credit-lines", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonOr<Record<string, unknown>>(req, {});
  const livemode = paymentsLivemode();

  if (body.status === "pending") {
    const { data, error } = await ctx.admin.from("place_credit_lines").select("signed_at")
      .eq("livemode", livemode).eq("status", "pending").order("signed_at", { ascending: true });
    if (error) return json({ ok: false, error: `place_credit_lines: ${error.message}` }, 500);
    const rows = (data ?? []) as { signed_at: string }[];
    return json({ ok: true, test_mode: !livemode, pending: { count: rows.length, oldest_signed_at: rows[0]?.signed_at ?? null } });
  }

  const [linesRes, accountsRes] = await Promise.all([
    ctx.admin.rpc("admin_credit_lines", { p_livemode: livemode }),
    ctx.admin.from("place_payment_accounts").select("place_id").eq("livemode", livemode).limit(500),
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
      ctx.admin.from("place_profiles").select("id, name, google_name").in("id", ids),
      ctx.admin.rpc("place_credit_room_batch", { p_place_ids: ids, p_livemode: livemode }),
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
});
