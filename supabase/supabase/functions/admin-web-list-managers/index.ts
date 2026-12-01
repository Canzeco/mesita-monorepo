// Supabase Edge Function — admin-web-list-managers
//
// Admin › Manage › Managers (MESITA-5386): every person who manages a place
// on Mesita Business — one row per person and place, revoked rows left out,
// newest first — with the place, role, how they proved it, and when it
// expires. Read-only; super-admin only.
//
// Body: {}
// Response: { ok: true, managers: ManagerRow[] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/http.ts";
import { requireAdminRequest } from "../_shared/request.ts";
import { nonBlank } from "../_shared/input.ts";
import { authEmails, personName } from "../_shared/people.ts";
import { readAllPages } from "../_shared/vip-codes.ts";

type Raw = {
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

const SELECT =
  "id, place_id, consumer_id, role, method, verified_at, expires_at, created_at, consumers(full_name, first_name, last_name, code, phone), places(place_profiles(name, google_name))";

serveJson("admin-web-list-managers", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  let rows: Raw[];
  let emails: Map<string, string>;
  try {
    [rows, emails] = await Promise.all([
      readAllPages<Raw>((from, to) =>
        admin.from("place_managers").select(SELECT).is("revoked_at", null)
          .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as PromiseLike<
            { data: Raw[] | null; error: { message: string } | null }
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
      role: nonBlank(r.role) ?? "manager",
      method: nonBlank(r.method),
      verifiedAt: r.verified_at,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    })),
  });
});
