// business-identity-get's places (MESITA-5448): the caller's open team
// invites are taken first, then every place they run or asked to run, with
// its name and photo, owners first.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { isLiveManager, MANAGER_COLUMNS, type ManagerRow } from "./place-access.ts";
import { readPlaces } from "../places/place-read.ts";

type PlaceState = "owner" | "expired" | "pending" | "rejected";

export type BusinessPlace = {
  place_id: string;
  state: PlaceState;
  role: "owner" | "editor" | null;
  method: string | null;
  expires_at: string | null;
  decision_note: string | null;
  name: string | null;
  photo: string | null;
};

export async function listBusinessPlaces(
  admin: SupabaseClient,
  user: AuthedUser,
  consumerId: string | null,
): Promise<Response | BusinessPlace[]> {
  const places: Array<{
    place_id: string;
    state: PlaceState;
    role: "owner" | "editor" | null;
    method: string | null;
    expires_at: string | null;
    decision_note: string | null;
    at: string;
  }> = [];

  if (consumerId && user.emailLower) {
    const accepted = await admin.rpc("place_invite_accept", { p_email: user.emailLower, p_consumer_id: consumerId });
    if (accepted.error) console.error("[business-identity-get] place_invite_accept:", accepted.error.message);
  }

  if (consumerId) {
    const [rows, reqs] = await Promise.all([
      admin.from("place_managers").select(MANAGER_COLUMNS).eq("consumer_id", user.id).is("revoked_at", null),
      admin.from("place_verification_requests")
        .select("place_id, status, decision_note, created_at, decided_at")
        .eq("consumer_id", user.id)
        .in("status", ["pending", "rejected"])
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    if (rows.error) return json({ ok: false, error: rows.error.message }, 500);
    if (reqs.error) return json({ ok: false, error: reqs.error.message }, 500);
    const seen = new Set<string>();
    for (const r of (rows.data ?? []) as ManagerRow[]) {
      seen.add(r.place_id);
      places.push({
        place_id: r.place_id,
        state: isLiveManager(r) ? "owner" : "expired",
        role: r.role,
        method: r.method,
        expires_at: r.expires_at,
        decision_note: null,
        at: r.verified_at,
      });
    }
    for (const r of (reqs.data ?? []) as Array<{ place_id: string; status: string; decision_note: string | null; created_at: string; decided_at: string | null }>) {
      if (seen.has(r.place_id)) continue;
      seen.add(r.place_id);
      places.push({
        place_id: r.place_id,
        state: r.status === "pending" ? "pending" : "rejected",
        role: null,
        method: null,
        expires_at: null,
        decision_note: r.decision_note,
        at: r.decided_at ?? r.created_at,
      });
    }
  }

  const names = new Map<string, { name: string | null; photo: string | null }>();
  if (places.length > 0) {
    const { data, error } = await readPlaces(admin, "id, name, photos")
      .in("id", places.map((p) => p.place_id));
    if (error) return json({ ok: false, error: error.message }, 500);
    for (const row of (data ?? []) as Array<{ id: string; name: string | null; photos: string[] | null }>) {
      names.set(row.id, { name: row.name, photo: row.photos?.[0] ?? null });
    }
  }

  const rank: Record<PlaceState, number> = { owner: 0, pending: 1, expired: 2, rejected: 3 };
  places.sort((a, b) => rank[a.state] - rank[b.state] || Date.parse(b.at) - Date.parse(a.at));

  return places.map(({ at: _at, ...p }) => ({
    ...p,
    name: names.get(p.place_id)?.name ?? null,
    photo: names.get(p.place_id)?.photo ?? null,
  }));
}
