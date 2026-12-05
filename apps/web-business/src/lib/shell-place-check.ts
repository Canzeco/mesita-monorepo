"use server";

import { efInvoke } from "@/lib/supabase-ef";
import { placeOnboarded, readOnboarding } from "@/lib/onboarding";

// MESITA-3590: whether a remembered place pick still opens. Mesita staff may
// pick any place, so their pick cannot be checked against the places they
// run; after an admin Reset it named a deleted place and every menu row
// opened "not found". The server answers through the same door the place
// layout reads (business-place-get: staff and whoever runs the place;
// 404 for an unknown id).
export async function shellPlaceStatus(placeId: string): Promise<"open" | "gone" | "unknown"> {
  const r = await efInvoke<{ place: { id?: string } | null }>("business-place-get", { place_id: placeId });
  if (r.ok) return r.data.place?.id === placeId ? "open" : "gone";
  // 404: no such place (or not yours); 400: not a place id at all.
  // Anything else is a failed read, which proves nothing either way.
  return r.status === 404 || r.status === 400 ? "gone" : "unknown";
}

// MESITA-5865: the Manage gate of a place the menu lists as not onboarded,
// asked again on a navigation: neither layout is read again when the owner
// moves inside the console, so a line approved meanwhile would show only on
// the next load. The same door and the same rule as the place layout
// (business-place-get's `onboarding`, placeOnboarded). null: the read failed,
// which proves nothing, so the menu keeps its last answer.
export async function shellPlaceOnboarded(placeId: string): Promise<boolean | null> {
  const r = await efInvoke<{ onboarding?: unknown }>("business-place-get", { place_id: placeId });
  return r.ok ? placeOnboarded(readOnboarding(r.data.onboarding)) : null;
}
