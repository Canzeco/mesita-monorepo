"use client";

// Profile's boxes, one shown at a time (MESITA-6781), each with its own
// address: the page's hash (`/profile#photos`). The header's sub-page bar
// links them and PlaceSection shows the one the address names, so both read
// the same fact (MESITA-7676). Every box stays mounted: a draft survives.

import { useSyncExternalStore } from "react";

export const PROFILE_VIEWS = ["basics", "photos", "location", "hours", "links", "reviews", "reservations"] as const;
export type ProfileView = (typeof PROFILE_VIEWS)[number];

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
/** The last box read Settings until MESITA-7538; its old links still open it. */
const readHash = () => window.location.hash.slice(1).replace(/^settings$/, "reservations");

/** The box the address names, else Basics. */
export function useProfileView(): ProfileView {
  const hash = useSyncExternalStore(onHash, readHash, () => "");
  return PROFILE_VIEWS.find((k) => k === hash) ?? "basics";
}
