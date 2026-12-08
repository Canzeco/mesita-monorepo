"use server";

import { efInvoke } from "@/lib/supabase-ef";

// MESITA-3590: whether a remembered place pick still opens. Mesita staff may
// pick any place, so their pick cannot be checked against the places they
// run; after an admin Reset it named a deleted place and every menu row
// opened "not found". The server answers through the same door the place
// layout reads (business-place-get: staff and whoever runs the place;
// 404 for an unknown id).
export async function shellPlaceStatus(placeId: string): Promise<"open" | "gone" | "unknown"> {
  const r = await efInvoke<{ place: { id?: string } | null }>("business-place-get", { place_id: placeId });
  if (r.ok) return r.data.place?.id === placeId ? "open" : "gone";
  // 404: no such place (or not yours); 403: refused; 400: not a place id at
  // all — the same three the place layout answers notFound() for
  // (lib/place-view.ts). Anything else is a failed read, which proves nothing.
  return r.status === 400 || r.status === 403 || r.status === 404 ? "gone" : "unknown";
}
