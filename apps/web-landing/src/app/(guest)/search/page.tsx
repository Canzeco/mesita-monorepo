import { titledMetadata } from "@/lib/request-language";

import { WIDE_PAGE_H } from "@/components/guest/chrome";
import { SearchClient } from "@/components/guest/search/SearchClient";
import { cn } from "@/lib/utils";

// /search (MESITA-6438): the map and its results, behind GUEST_WEB like every
// guest page. Off, proxy.ts answers /search before this page with the "Open
// Mesita" page [...path]/route.ts sent before it existed. On, the map fills the
// centre column on a desktop (a place opens in the right one, J5) and the
// whole width between the header and the bottom bar on a phone.
//
// The Maps key is public by design (NEXT_PUBLIC_, restricted by HTTP referrer
// in Google Cloud). It lives on the mesita-web-landing Vercel project as a
// Config variable and is inlined at build time, so setting it needs a rebuild
// (MESITA-6484, MESITA-6487). With none, SearchMap draws its plain fallback
// and the rail still loads.
export const dynamic = "force-dynamic";

// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("search", {
  alternates: { canonical: "/search" },
});

export default function SearchPage() {
  const mapKey = process.env.NEXT_PUBLIC_GMP_KEY ?? "";
  return (
    // The phone: the screen less the bar (4.5rem plus the safe area); the map
    // is the page (MESITA-6485). From md: the screen less the 72px top bar
    // (MESITA-6611, WIDE_PAGE_H).
    <div
      className={cn(
        "guest-web bg-card flex h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] min-h-[28rem] flex-col",
        WIDE_PAGE_H,
      )}
      data-guest-search
    >
      <SearchClient apiKey={mapKey} />
    </div>
  );
}
