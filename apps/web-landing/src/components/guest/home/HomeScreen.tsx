import { Suspense } from "react";
import { CatalogRails, type Lens } from "./CatalogRails";
import { HomeLoadingFrame } from "./HomeLoadingFrame";
import { PlaceGoneNotice } from "../place/PlaceGoneNotice";
import { WideSearch } from "../search/WideSearch";
import { PhoneOnly } from "../use-wide";

/** Home's box: the window's height less the bottom bar (Home draws its own
 *  header, MESITA-6485) (4.5rem and the safe area); on a tablet or a desktop the window less the
 *  64px top menu (MESITA-6480). The list scrolls inside it, so the bands stay put and
 *  pull-to-reload reads the list's own scroll. */
export const HOME_FRAME =
  "guest-web flex h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] min-h-0 flex-col md:h-[calc(100dvh-4rem)]";

// HOME (MESITA-6436): what `/`, /home/nearby and /home/popular draw with the
// guest web on. The lens comes from the address the server rendered; the
// screen swaps it in place after that. Suspense, because the screen reads
// ?row= (useSearchParams).
// From md the same routes draw Search's screen instead (MESITA-6489).
export function HomeScreen({ lens }: { lens: Lens }) {
  return (
    <>
      {/* Below md the phone app's Home; from md Search's screen (MESITA-6489). */}
      <PhoneOnly>
        <div className={`${HOME_FRAME} md:hidden`} data-guest-home>
          <Suspense fallback={<HomeLoadingFrame />}>
            <CatalogRails initialLens={lens} />
          </Suspense>
        </div>
      </PhoneOnly>
      <WideSearch lens={lens} />
      {/* A place that is gone lands here with ?gone= (MESITA-6437). */}
      <Suspense>
        <PlaceGoneNotice />
      </Suspense>
    </>
  );
}
