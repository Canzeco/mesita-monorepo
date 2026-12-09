"use client";

import { useWide } from "../use-wide";
import { SearchClient } from "./SearchClient";

// HOME FROM md IS SEARCH'S SCREEN (MESITA-6489, Pato 2026-12-09: "both home
// and search are shown in the same screen"): the design's Search, the map's
// places left and the map right (MESITA-6496). Below md Home stays the phone
// app's Home. The screen mounts only on a wide window, so a phone never loads
// it hidden.
export function WideSearch() {
  const wide = useWide();
  return (
    <div
      className="guest-web bg-card hidden h-[calc(100dvh-4rem)] min-h-[28rem] flex-col md:flex"
      data-guest-search
    >
      {wide && <SearchClient apiKey={process.env.NEXT_PUBLIC_GMP_KEY ?? ""} />}
    </div>
  );
}
