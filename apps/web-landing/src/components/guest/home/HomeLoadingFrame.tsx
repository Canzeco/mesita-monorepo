import { FamilyMark } from "@/lib/family-icons";
import { Wordmark } from "../BrandHeader";
import { RowFallback } from "./DiscoverFallback";
import { Skeleton, SkeletonLine } from "./Skeleton";

// HOME'S LOADING FRAME (MESITA-5317: the real frame, only data grey):
// CatalogRails' bands, block for block (MESITA-6480): the top bar with the
// lens switch in its real words and the location box, the families row of
// chips, then the cards. Below md the phone app's bands (MESITA-6486): the
// wordmark and the location box, the lens boxes with their pictures, the
// family circles, then the rows. A plain module, so a server loading.tsx can draw
// it; the words are English here (the lens words land with the screen).
const LENS_WORDS = ["Nearby", "Popular", "Social"] as const;
const LENS_KEYS = ["near", "all", "social"] as const;

export function HomeLoadingFrame() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy>
      <p role="status" className="sr-only">
        Loading Home
      </p>
      {/* Below md: the phone app's header, lens bar and circles. */}
      <div className="bg-card flex shrink-0 flex-col md:hidden">
        <div className="guest-dark bg-card flex h-14 items-center gap-3 pr-2 pl-4">
          <Wordmark />
          <Skeleton className="ml-auto h-10 w-36 rounded-[18px]" />
        </div>
        <div className="flex gap-1 px-2 pt-[18px] pb-2">
          {LENS_WORDS.map((label, i) => (
            <span
              key={label}
              className={
                "flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[18px] border px-2 text-sm font-semibold " +
                (i === 0 ? "bg-foreground text-card border-foreground" : "bg-card border-border text-muted-foreground")
              }
            >
              <FamilyMark name={LENS_KEYS[i]} size={18} className="shrink-0" />
              <span className="truncate">{label}</span>
            </span>
          ))}
        </div>
      </div>
      <div className="bg-card border-border flex h-21 shrink-0 items-center gap-0.5 overflow-hidden border-b px-2 md:hidden">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="type-meta flex min-w-14 shrink-0 flex-col items-center gap-0.5 pb-1">
            <span className="bg-card border-border flex h-11 w-11 rounded-full border" />
            <SkeletonLine className="w-full" bar="mx-auto right-0 w-8" />
          </div>
        ))}
      </div>
      {/* From md: the one top bar and the text chips (MESITA-6480); from lg
        the Round 4 board's sizes and insets (MESITA-6573), as CatalogRails. */}
      <div className="bg-card hidden shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-2 md:flex lg:justify-between lg:px-8 lg:pt-6 lg:pb-0">
        <div className="bg-muted flex w-full gap-1 rounded-[14px] p-1 sm:w-auto lg:rounded-[13px] lg:bg-soft">
          {LENS_WORDS.map((label, i) => (
            <span
              key={label}
              className={
                i === 0
                  ? "bg-card text-foreground flex h-10 flex-1 items-center justify-center rounded-[10px] px-4 text-sm font-semibold shadow-sm sm:flex-none lg:h-[34px] lg:bg-white lg:font-bold lg:text-[#171717] lg:shadow-[0_1px_2px_rgba(0,0,0,.08)]"
                  : "text-muted-foreground flex h-10 flex-1 items-center justify-center rounded-[10px] px-4 text-sm font-medium sm:flex-none lg:h-[34px] lg:font-semibold lg:text-[#5d5d5d]"
              }
            >
              {label}
            </span>
          ))}
        </div>
        <Skeleton className="h-10 w-36 rounded-[18px] lg:rounded-[12px]" />
      </div>
      <div className="bg-card border-border hidden shrink-0 items-center gap-2 overflow-hidden border-b pt-1 pb-3 pl-4 md:flex lg:border-b-0 lg:pt-[18px] lg:pb-1 lg:pl-8">
        {["w-20", "w-14", "w-26", "w-18", "w-14", "w-22", "w-20", "w-18", "w-16"].map((w, i) => (
          <Skeleton key={i} className={`h-10 shrink-0 rounded-full lg:h-[34px] ${w}`} />
        ))}
      </div>
      <div className="bg-card @container flex min-h-0 flex-1 flex-col overflow-hidden">
        <RowFallback />
      </div>
    </div>
  );
}
