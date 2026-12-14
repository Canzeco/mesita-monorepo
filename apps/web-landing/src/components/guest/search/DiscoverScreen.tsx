import { WIDE_PAGE_H } from "@/components/guest/chrome";
import { cn } from "@/lib/utils";

import { CreateBar } from "./CreateBar";
import { SearchClient } from "./SearchClient";

/** DISCOVER, the map and its places (MESITA-6683): `/` (app/(guest)/search)
 *  draws it, and so does a place opened at its own address, behind the
 *  place's modal (MESITA-6741, Pato: "why do I see that background in the
 *  modal, the old routes"). The phone: the screen less the bar (4.5rem plus
 *  the safe area), the map is the page (MESITA-6485). From md: the screen's
 *  full height beside the side menu (MESITA-6673, WIDE_PAGE_H). The Create
 *  bar sits on top of it (MESITA-6880).
 *
 *  The Maps key is public by design (NEXT_PUBLIC_, restricted by HTTP
 *  referrer); it is inlined at build time (MESITA-6484). With none, SearchMap
 *  draws its plain fallback and the rail still loads. */
export function DiscoverScreen({ initialQuery = "" }: { initialQuery?: string }) {
  const mapKey = process.env.NEXT_PUBLIC_GMP_KEY ?? "";
  return (
    <div
      className={cn(
        "guest-web bg-card flex h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] min-h-[28rem] flex-col",
        WIDE_PAGE_H,
      )}
      data-guest-search
    >
      <CreateBar />
      <SearchClient apiKey={mapKey} initialQuery={initialQuery} />
    </div>
  );
}
