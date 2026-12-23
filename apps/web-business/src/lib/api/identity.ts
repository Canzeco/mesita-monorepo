"use server";

// Who the caller is: their email, their places and the feature flags
// (business-identity-get).
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import { placeOnboarded, readOnboarding } from "@/lib/onboarding";
import type { SeatRole } from "@/lib/roles";
import { readCapabilities, type Capabilities } from "@/lib/routes";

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
  /** MESITA-7447: they asked its owner to let them in. */
  join?: JoinAsk | null;
};

export type JoinAsk = { status: "waiting" | "declined" | "expired"; asked_at: string };

type Identity = {
  email: string | null;
  phone: string | null;
  isSuperAdmin: boolean;
  places: MyPlace[];
  /** Someone offered you a place (MESITA-7469); it waits on Places. */
  offered: boolean;
  /** MESITA-5537: every feature flag's state, the server's answer on each
   *  read. A flag the server did not send (an older server, a failed read)
   *  is absent, and absent reads as off: the client never decides. */
  flags: Record<string, boolean>;
  /** MESITA-7700: Mesita's global switches. One the server did not send (an
   *  older server) reads as its default, so nothing changes until one is off. */
  capabilities: Capabilities;
  /** MESITA-7708: the places where Rewards is open while its switch is off. */
  rewardsTestPlaces: string[];
  /** Present only when taking the caller's team invites failed (MESITA-6171); the rest is still true. */
  inviteError: string | null;
};

/** The flags as sent: only a real boolean true is on. */
function readFlags(v: unknown): Record<string, boolean> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([name, on]) => [name, on === true]));
}

export async function getIdentity(): Promise<Result<Identity>> {
  const r = await efInvoke<Omit<Identity, "places" | "offered" | "inviteError" | "capabilities" | "rewardsTestPlaces"> & { ok: true; capabilities?: unknown; rewards_test_places?: unknown; invite_error?: unknown; offered?: boolean; places?: Array<Omit<MyPlace, "onboarded"> & { onboarding?: unknown }> }>(
    "business-identity-get",
    {},
  );
  if (!r.ok) return fail(r);
  const { email, phone, isSuperAdmin } = r.data;
  const inviteError = typeof r.data.invite_error === "string" ? r.data.invite_error : null;
  const places = (r.data.places ?? []).map(({ onboarding, ...p }) => ({ ...p, onboarded: placeOnboarded(readOnboarding(onboarding)) }));
  const capabilities = readCapabilities(r.data.capabilities);
  const tests = r.data.rewards_test_places;
  const rewardsTestPlaces = Array.isArray(tests) ? tests.filter((id): id is string => typeof id === "string") : [];
  // MESITA-7700: bids are part of Payments. With Payments off the `bids` flag
  // reads off here, so every reader of the flag hides them too.
  const flags = readFlags(r.data.flags);
  if (!capabilities.payments) flags.bids = false;
  return { ok: true, data: { email, phone, isSuperAdmin, places, offered: r.data.offered === true, flags, capabilities, rewardsTestPlaces, inviteError } };
}
