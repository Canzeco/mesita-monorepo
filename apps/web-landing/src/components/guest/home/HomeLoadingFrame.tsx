import { FamilyMark } from "@/lib/family-icons";
import { RowFallback } from "./DiscoverFallback";
import { Skeleton, SkeletonLine } from "./Skeleton";

// HOME'S LOADING FRAME (MESITA-5317: the real frame, only data grey),
// imported from the old guest web for Home on mesita.ai (MESITA-6436):
// CatalogRails' bands, block for block: the location band with its 40px box,
// the 56px Nearby · Popular bar in its real words, the 84px families strip,
// then the rows. A plain module, so a server loading.tsx can draw it; the
// words are English here (the lens words land with the screen).
const LENS_WORDS = [
  ["near", "Nearby"],
  ["all", "Popular"],
] as const;

export function HomeLoadingFrame() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy>
      <p role="status" className="sr-only">
        Loading Home
      </p>
      <div className="bg-card border-border flex h-14 shrink-0 items-center border-b pr-2 pl-4">
        <Skeleton className="ml-auto h-10 w-36 rounded-full" />
      </div>
      <div className="bg-card border-border flex h-14 shrink-0 items-center gap-1 border-b px-2">
        {LENS_WORDS.map(([key, label]) => (
          <span
            key={key}
            className="bg-card border-border text-muted-foreground flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[18px] border px-2 text-sm font-semibold"
          >
            <FamilyMark name={key} size={18} className="shrink-0" />
            <span className="truncate">{label}</span>
          </span>
        ))}
      </div>
      <div className="bg-card border-border flex h-21 shrink-0 items-center gap-0.5 overflow-hidden border-b px-2">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="type-meta flex min-w-14 shrink-0 flex-col items-center gap-0.5 pb-1">
            <span className="bg-card border-border flex h-11 w-11 rounded-full border" />
            <SkeletonLine className="w-full" bar="mx-auto right-0 w-8" />
          </div>
        ))}
      </div>
      <div className="bg-card @container flex min-h-0 flex-1 flex-col overflow-hidden">
        <RowFallback />
      </div>
    </div>
  );
}
