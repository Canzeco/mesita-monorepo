import { Suspense } from "react";
import { WIDE_PAGE_H } from "../chrome";
import { CatalogRails, type Lens } from "./CatalogRails";
import { HomeLoadingFrame } from "./HomeLoadingFrame";
import { PlaceGoneNotice } from "../place/PlaceGoneNotice";

/** Home's box: the window's height less the bottom bar (Home draws its own
 *  header, MESITA-6485) (4.5rem and the safe area); on a tablet or a desktop
 *  the window's full height beside the side menu (MESITA-6673, WIDE_PAGE_H). The list
 *  scrolls inside it, so the phone's bands stay put and pull-to-reload reads
 *  the list's own scroll; from md the header scrolls with the cards. */
export const HOME_FRAME = `guest-web flex h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] min-h-0 flex-col ${WIDE_PAGE_H}`;

// HOME (MESITA-6436): what `/`, /home/nearby and /home/popular draw with the
// guest web on. The lens comes from the address the server rendered; the
// screen swaps it in place after that. Suspense, because the screen reads
// ?row= (useSearchParams).
// From md too (MESITA-6563, Pato: "for home use card grid no map"); MESITA-6489
// had them draw Search's screen. The Round 4 board's insets (24 over, 32 at
// the sides, 18 between bands, MESITA-6573) live in CatalogRails' bands, not
// in HOME_FRAME, so SocialHome's top bar gets them too.
export function HomeScreen({ lens }: { lens: Lens }) {
  return (
    <>
      {/* The card grid at every width (MESITA-6563: Home has no map). */}
      <div className={HOME_FRAME} data-guest-home>
        <Suspense fallback={<HomeLoadingFrame />}>
          <CatalogRails initialLens={lens} />
        </Suspense>
      </div>
      {/* A place that is gone lands here with ?gone= (MESITA-6437). */}
      <Suspense>
        <PlaceGoneNotice />
      </Suspense>
    </>
  );
}
