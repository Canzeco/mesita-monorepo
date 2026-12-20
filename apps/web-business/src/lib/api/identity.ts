"use server";

// Who the caller is: their email, their places and the feature flags
// (business-identity-get).
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import { placeOnboarded, readOnboarding } from "@/lib/onboarding";
import type { SeatRole } from "@/lib/roles";

// ── Identity ────────────────────────────────────────────────────────────

export type MyPlaceState = "owner" | "expired" | "pending" | "rejected";

export type MyPlace = {
  place_id: string;
  name: string | null;
  photo: string | null;
  state: MyPlaceState;
  /** owner | editor | viewer on a place you run (MESITA-3120, MESITA-6944); null for a request. */
  role: SeatRole | null;
  method: string | null;
  expires_at: string | null;
  decision_note: string | null;
  /** MESITA-5865: placeOnboarded, from the server's
   *  `onboarding.ever_approved_line`, so the menu knows from the first frame
   *  whether Payments wears its Activate box. A failed or missing read is
   *  true. */
  onboarded: boolean;
  /** MESITA-7443: the organization that holds it; null in none. */
  organization_id: string | null;
  /** MESITA-7447: they asked its owner to let them in. */
  join?: JoinAsk | null;
};

export type JoinAsk = { status: "waiting" | "declined" | "expired"; organization: string | null; asked_at: string };

/** An organization the caller owns, or one that holds a place they can open. */
export type MyOrganization = { id: string; name: string; /** Absent from an older server. */ logo?: string | null; owner: boolean; /** On their own: someone offered them a place (MESITA-7469). */ offered?: boolean; /** On their own: false until they save its name, asked at sign-up (MESITA-7552). Absent from an older server, which asks nothing. */ named?: boolean };

type Identity = {
  email: string | null;
  phone: string | null;
  isSuperAdmin: boolean;
  places: MyPlace[];
  /** Null: an older server, or the read failed. The console then asks nothing. */
  organizations: MyOrganization[] | null;
  /** MESITA-5537: every feature flag's state, the server's answer on each
   *  read. A flag the server did not send (an older server, a failed read)
   *  is absent, and absent reads as off: the client never decides. */
  flags: Record<string, boolean>;
  /** Present only when taking the caller's team invites failed (MESITA-6171); the rest is still true. */
  inviteError: string | null;
};

/** The flags as sent: only a real boolean true is on. */
function readFlags(v: unknown): Record<string, boolean> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([name, on]) => [name, on === true]));
}

export async function getIdentity(): Promise<Result<Identity>> {
  const r = await efInvoke<Omit<Identity, "places" | "organizations" | "inviteError"> & { ok: true; invite_error?: unknown; organizations?: MyOrganization[] | null; places?: Array<Omit<MyPlace, "onboarded"> & { onboarding?: unknown }> }>(
    "business-identity-get",
    {},
  );
  if (!r.ok) return fail(r);
  const { email, phone, isSuperAdmin } = r.data;
  const inviteError = typeof r.data.invite_error === "string" ? r.data.invite_error : null;
  const places = (r.data.places ?? []).map(({ onboarding, ...p }) => ({ ...p, organization_id: p.organization_id ?? null, onboarded: placeOnboarded(readOnboarding(onboarding)) }));
  return { ok: true, data: { email, phone, isSuperAdmin, places, organizations: r.data.organizations ?? null, flags: readFlags(r.data.flags), inviteError } };
}
