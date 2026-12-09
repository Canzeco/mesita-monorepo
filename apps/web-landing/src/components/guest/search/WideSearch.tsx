"use client";

import type { Lens } from "../home/CatalogRails";
import { useWide } from "../use-wide";
import { SearchClient } from "./SearchClient";

// HOME FROM md IS SEARCH'S SCREEN (MESITA-6489, Pato 2026-12-09: "both home
// and search are shown in the same screen"): the map left, Home's catalog
// right (MESITA-6493). Below md Home stays the phone app's Home. The screen
// mounts only on a wide window, so a phone never loads it hidden.
export function WideSearch({ lens }: { lens: Lens }) {
  const wide = useWide();
  return (
    <div
      className="guest-web bg-card hidden h-[calc(100dvh-4rem)] min-h-[28rem] flex-col md:flex"
      data-guest-search
    >
      {wide && (
        <SearchClient
          apiKey={process.env.NEXT_PUBLIC_GMP_KEY ?? ""}
          lens={lens}
        />
      )}
    </div>
  );
}
