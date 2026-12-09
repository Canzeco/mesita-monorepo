import { Suspense } from "react";
import { CatalogRails, type Lens } from "./CatalogRails";
import { HomeLoadingFrame } from "./HomeLoadingFrame";

// HOME (MESITA-6436): what `/`, /home/nearby and /home/popular draw with the
// guest web on. The lens comes from the address the server rendered; the
// screen swaps it in place after that. Suspense, because the screen reads
// ?row= (useSearchParams) and these pages are static.
export function HomeScreen({ lens }: { lens: Lens }) {
  return (
    <Suspense fallback={<HomeLoadingFrame />}>
      <CatalogRails initialLens={lens} />
    </Suspense>
  );
}
