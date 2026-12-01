import { BrandHeader } from "@/components/consumer/ModeTabs";
import { RowFallback } from "@/components/consumer/home/DiscoverFallback";
import { Skeleton, SkeletonLine } from "@/components/shared/Skeleton";
import { FamilyMark } from "@/lib/family-icons";

// Home's loading frame: CatalogRails' bands, block for block (MESITA-5317:
// the real frame, only data grey) — the white header with the 40px location
// box, the 56px Nearby · Popular · Social bar in its real words (MESITA-5176;
// none chosen yet, the guest's last pick lands with the page), the 84px
// families strip (Menu, then circles), then full-width rows (MESITA-4410).
// Drawn by every frame that can stand before Home lands (the discovery group,
// the shell, a full page load), so a tap on Home never shows a spinner first
// (MESITA-2840). The words mirror CatalogRails' LENSES; that module is a
// client one, so its constants can't be read from here.
const LENS_WORDS = [
  ["near", "Nearby"],
  ["all", "Popular"],
  ["social", "Social"],
] as const;

export function HomeLoadingFrame() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy>
      <p role="status" className="sr-only">
        Loading Home
      </p>
      <BrandHeader>
        <Skeleton className="ml-auto h-10 w-36 rounded-full" />
      </BrandHeader>
      <div className="bg-card border-border flex h-14 shrink-0 items-center gap-2 border-b px-2">
        {LENS_WORDS.map(([key, label]) => (
          <span
            key={key}
            className="bg-card border-border text-muted-foreground flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-semibold"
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
      <div className="bg-card flex min-h-0 flex-1 flex-col overflow-hidden">
        <RowFallback />
      </div>
    </div>
  );
}
