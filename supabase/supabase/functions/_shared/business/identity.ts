// business-identity-get's places (MESITA-5448): the caller's open team
// invites are taken first, then every place they run or asked to run, with
// its name and photo, owners first.
//
// MESITA-5865: each place also carries `onboarding: { ever_approved_line }`
// (onboarding-state.ts, derived from the credit lines, never stored), so the
// Business menu knows Onboard from Offers and Credit from the first frame and
// on /places and /account. null when the read failed: the menu then keeps
// Offers and Credit, as a failed read always has.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { isLiveManager, MANAGER_COLUMNS, type ManagerRow } from "./place-access.ts";
import { readPlaces } from "../places/place-read.ts";
import { paymentsLivemode, type ReadEnv } from "../integrations/stripe/stripe.ts";
import { everApprovedLineByPlace } from "./onboarding-state.ts";

type PlaceState = "owner" | "expired" | "pending" | "rejected";

type BusinessPlace = {
  place_id: string;
  state: PlaceState;
  role: "owner" | "editor" | "viewer" | null;
  method: string | null;
  expires_at: string | null;
  decision_note: string | null;
  name: string | null;
  photo: string | null;
  /** The menu's gate (MESITA-5865); null when its read failed. */
  onboarding: { ever_approved_line: boolean | null };
  /** MESITA-7447: they asked its owner to join; null when they did not. */
  join: JoinAsk | null;
};
export type JoinAsk = { status: "waiting" | "declined" | "expired"; organization: string | null; asked_at: string };

/** The newest request of theirs per place, an accepted one left out. */
async function joinAsks(admin: SupabaseClient, userId: string): Promise<Map<string, JoinAsk>> {
  const { data, error } = await admin.from("place_join_requests")
    .select("place_id, status, created_at, places!inner(organization_places(organizations(name)))")
    .eq("consumer_id", userId).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`place_join_requests: ${error.message}`);
  const out = new Map<string, JoinAsk | null>();
  type Held = { organizations: { name: string } | null } | null;
  for (const r of (data ?? []) as unknown as { place_id: string; status: string; created_at: string; places: { organization_places: Held | Held[] } }[]) {
    if (out.has(r.place_id)) continue;
    const held = [r.places.organization_places].flat()[0];
    const late = Date.parse(r.created_at) <= Date.now() - 30 * 86_400_000;
    out.set(r.place_id, r.status === "accepted" ? null : {
      status: r.status === "declined" ? "declined" : r.status === "expired" || late ? "expired" : "waiting",
      organization: held?.organizations?.name ?? null,
      asked_at: r.created_at,
    });
  }
  return new Map([...out].filter((e): e is [string, JoinAsk] => e[1] !== null));
}

export async function listBusinessPlaces(
  admin: SupabaseClient,
  user: AuthedUser,
  consumerId: string | null,
  env?: ReadEnv,
): Promise<Response | { places: BusinessPlace[]; inviteError: string | null }> {
  const places: Array<{
    place_id: string;
    state: PlaceState;
    role: "owner" | "editor" | "viewer" | null;
    method: string | null;
    expires_at: string | null;
    decision_note: string | null;
    join?: JoinAsk;
    at: string;
  }> = [];

  // MESITA-6171: a failed acceptance is logged and reported (the caller's
  // `invite_error`), never silent; the places below still answer.
  let inviteError: string | null = null;
  if (consumerId && user.emailLower) {
    const accepted = await admin.rpc("place_invite_accept", { p_email: user.emailLower, p_consumer_id: consumerId });
    if (accepted.error) {
      console.error("[business-identity-get] place_invite_accept:", accepted.error.message);
      inviteError = "Your team invites could not be taken just now. Sign in again in a minute.";
    }
  }

  if (consumerId) {
    const [rows, reqs, joins] = await Promise.all([
      admin.from("place_members").select(MANAGER_COLUMNS).eq("consumer_id", user.id).is("revoked_at", null),
      admin.from("place_verification_requests")
        .select("place_id, status, decision_note, created_at, decided_at")
        .eq("consumer_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50),
      // A failed read hides their request, never their places.
      joinAsks(admin, user.id).catch((err) => {
        console.error("[business-identity-get] join requests:", err instanceof Error ? err.message : err);
        return new Map<string, JoinAsk>();
      }),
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
    const askedFor = (placeId: string, join: JoinAsk) => {
      seen.add(placeId);
      places.push({
        place_id: placeId, state: join.status === "waiting" ? "pending" : "rejected", role: null, method: null, expires_at: null,
        decision_note: null, join, at: join.asked_at,
      });
    };
    for (const [id, join] of joins) if (join.status === "waiting" && !seen.has(id)) askedFor(id, join);
    for (const r of (reqs.data ?? []) as Array<{ place_id: string; status: string; decision_note: string | null; created_at: string; decided_at: string | null }>) {
      if (seen.has(r.place_id)) continue;
      seen.add(r.place_id);
      // MESITA-6171: the newest request decides; an approved one is the
      // membership (gone if they left), never an older rejection.
      if (r.status === "approved") continue;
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
    for (const [id, join] of joins) if (join.status !== "waiting" && !places.some((p) => p.place_id === id)) askedFor(id, join);
  }

  const names = new Map<string, { name: string | null; photo: string | null }>();
  let everApproved: Map<string, boolean> | null = new Map();
  if (places.length > 0) {
    const ids = places.map((p) => p.place_id);
    const [{ data, error }, ever] = await Promise.all([
      readPlaces(admin, "id, name, photos").in("id", ids),
      everApprovedLineByPlace(admin, ids, paymentsLivemode(env)).catch((err) => {
        console.error(`[business-identity-get] approved lines: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      }),
    ]);
    if (error) return json({ ok: false, error: error.message }, 500);
    everApproved = ever;
    for (const row of (data ?? []) as Array<{ id: string; name: string | null; photos: string[] | null }>) {
      names.set(row.id, { name: row.name, photo: row.photos?.[0] ?? null });
    }
  }

  const rank: Record<PlaceState, number> = { owner: 0, pending: 1, expired: 2, rejected: 3 };
  places.sort((a, b) => rank[a.state] - rank[b.state] || Date.parse(b.at) - Date.parse(a.at));

  return {
    places: places.map(({ at: _at, ...p }) => ({
      ...p,
      name: names.get(p.place_id)?.name ?? null,
      photo: names.get(p.place_id)?.photo ?? null,
      join: p.join ?? null,
      onboarding: { ever_approved_line: everApproved ? everApproved.get(p.place_id) ?? false : null },
    })),
    inviteError,
  };
}
