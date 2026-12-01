// Supabase Edge Function — admin-web-list-consumers
//
// Admin › Manage › Consumers (MESITA-5386): every guest account (closed ones
// left out), newest first, with email, phone, VIP and how many places each
// manages; plus the VIP invitation codes the page issues and revokes (null
// when that read failed — it never fails the list). Read-only; super-admin only.
//
// Body: {}
// Response: { ok: true, consumers: ConsumerRow[], vipCodes: VipCode[] | null }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/http.ts";
import { requireAdminRequest } from "../_shared/request.ts";
import { nonBlank } from "../_shared/input.ts";
import { toPlan } from "../_shared/place-activity.ts";
import { authEmails, personName } from "../_shared/people.ts";
import { loadVipCodes, readAllPages, vipReason } from "../_shared/vip-codes.ts";

const SELECT =
  "id, code, full_name, first_name, last_name, phone, instagram_handle, instagram_verified_at, guest_class, plan, vip_invited_at, is_test_guest, created_at";

type Raw = {
  id: string;
  code: string | null;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  instagram_handle: string | null;
  instagram_verified_at: string | null;
  guest_class: string | null;
  plan: string | null;
  vip_invited_at: string | null;
  is_test_guest: boolean | null;
  created_at: string;
};

serveJson("admin-web-list-consumers", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  let rows: Raw[];
  let managed: { consumer_id: string }[];
  let emails: Map<string, string>;
  try {
    [rows, managed, emails] = await Promise.all([
      readAllPages<Raw>((from, to) =>
        admin.from("consumers").select(SELECT).is("deleted_at", null)
          .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as PromiseLike<
            { data: Raw[] | null; error: { message: string } | null }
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

  const codes = await loadVipCodes(admin);
  if (!codes.ok) console.warn("vip_codes_list_failed", JSON.stringify({ error: codes.error }));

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
      vipReason: vipReason(r),
      managesPlaces: places.get(r.id) ?? 0,
      isTest: r.is_test_guest === true,
      createdAt: r.created_at,
    })),
    vipCodes: codes.ok ? codes.codes : null,
  });
});
