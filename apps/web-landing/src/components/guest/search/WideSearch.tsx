"use client";

import { useSyncExternalStore } from "react";
import { SearchClient } from "./SearchClient";

// HOME FROM md IS SEARCH'S SCREEN (MESITA-6489, Pato 2026-12-09: "both home
// and search are shown in the same screen"): the map left, the catalog right.
// Below md Home stays the phone app's Home. The map mounts only on a wide
// window, so a phone never loads Google Maps for a hidden box.
const WIDE = "(min-width: 48rem)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function WideSearch() {
  const wide = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
  return (
    <div className="guest-web bg-card hidden h-[calc(100dvh-4rem)] min-h-[28rem] flex-col md:flex" data-guest-search>
      {wide && <SearchClient apiKey={process.env.NEXT_PUBLIC_GMP_KEY ?? ""} />}
    </div>
  );
}
