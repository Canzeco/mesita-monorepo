import { WIDE_PAGE_H } from "@/components/guest/chrome";
import { cn } from "@/lib/utils";

import type { CitySeed } from "@/lib/guide-server";

import { SearchClient } from "./SearchClient";

/** DISCOVER, the map and its places (MESITA-6683): the Guide's pages
 *  (GuidePage.tsx) draw it, and so does a place opened at its own address, behind the
 *  place's modal (MESITA-6741, Pato: "why do I see that background in the
 *  modal, the old routes"). Below lg: the whole screen, the phone's
 *  header included. From lg: the screen's
 *  height under the top bar (MESITA-7434, WIDE_PAGE_H). The Create
 *  bar floats at the foot (add/PlaceWait).
 *
 *  The Maps key is public by design (NEXT_PUBLIC_, restricted by HTTP
 *  referrer); it is inlined at build time (MESITA-6484). With none, SearchMap
 *  draws its plain fallback and the list still loads. */
export function DiscoverScreen({
  initialQuery = "",
  seed = null,
  cityOrder = null,
}: {
  initialQuery?: string;
  /** What the page read on the server (MESITA-8167); none behind a place. */
  seed?: CitySeed | null;
  cityOrder?: readonly string[] | null;
}) {
  const mapKey = process.env.NEXT_PUBLIC_GMP_KEY ?? "";
  return (
    <div
      className={cn(
        "guest-web bg-card flex h-dvh min-h-[28rem] flex-col",
        WIDE_PAGE_H,
      )}
      data-guest-search
    >
      <SearchClient
        apiKey={mapKey}
        initialQuery={initialQuery}
        seed={seed}
        cityOrder={cityOrder}
      />
    </div>
  );
}
