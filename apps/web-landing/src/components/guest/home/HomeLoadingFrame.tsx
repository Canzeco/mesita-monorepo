import { FamilyMark } from "@/lib/family-icons";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { Wordmark } from "../BrandHeader";
import { RowFallback } from "./DiscoverFallback";
import { Skeleton } from "./Skeleton";
import { WIDE_HEADER_BAND, WIDE_HEADER_COLUMN } from "./place-grid-classes";

// HOME'S LOADING FRAME (MESITA-5317: the real frame, only data grey):
// CatalogRails' bands, block for block (MESITA-6480): the top bar with the
// search field and the section pills in their real words, the family
// circles, then the cards (MESITA-6611). Below md the phone app's bands (MESITA-6486): the
// wordmark and the location box, the lens boxes with their pictures, the
// family circles, then the rows. A plain module, so a server loading.tsx can draw
// it; the words are English here (the lens words land with the screen).
const LENS_WORDS = ["Nearby", "Popular", "Social"] as const;
const LENS_KEYS = ["near", "all", "social"] as const;
const LENS_EMOJI = ["📍", "⭐", "😊"] as const;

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
        <div className="flex gap-1 bg-[var(--brand-pink-950)] px-2 pt-[18px] pb-2">
          {LENS_WORDS.map((label, i) => (
            <span
              key={label}
              className={
                "flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[18px] border px-2 text-sm font-semibold " +
                (i === 0 ? "border-white bg-white text-[var(--brand-pink-950)]" : "border-white/45 text-white")
              }
            >
              <FamilyMark name={LENS_KEYS[i]} size={18} className="shrink-0" />
              <span className="truncate">{label}</span>
            </span>
          ))}
        </div>
      </div>
      <div className="flex h-21 shrink-0 items-center gap-0.5 overflow-hidden bg-[var(--brand-pink-950)] px-2 md:hidden">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="type-meta flex min-w-14 shrink-0 flex-col items-center gap-0.5 pb-1">
            <span className="flex h-11 w-11 rounded-full border border-white/20 bg-white/10" />
            <span className="mx-auto mt-1 h-2.5 w-8 rounded bg-white/15" />
          </div>
        ))}
      </div>
      {/* From md: WideHomeHeader's two rows in the cards' column
        (MESITA-6611): the 60px field and the three section pills in their
        real words, then the family circles. */}
      <div className={WIDE_HEADER_BAND}>
       <div className={WIDE_HEADER_COLUMN}>
        <div className="flex flex-wrap items-stretch gap-4">
          <span className="h-15 min-w-0 flex-[1_1_420px] rounded-full bg-white/[0.12]" />
          <div className="grid min-w-0 flex-[1_1_520px] grid-cols-3 gap-2.5">
            {LENS_WORDS.map((label, i) => (
              <span
                key={label}
                className={
                  "flex h-15 items-center justify-center gap-2 rounded-full text-[17px] font-bold " +
                  (i === 0 ? "bg-white text-[var(--brand-pink-950)]" : "border border-white/45 text-white")
                }
              >
                <span aria-hidden>{LENS_EMOJI[i]}</span>
                {label}
              </span>
            ))}
          </div>
        </div>
        <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
          {/* Menu, All and every family: as many circles as the real row. */}
          {Array.from({ length: FILTERABLE_PLACE_FAMILIES.length + 2 }, (_, i) => (
            <div key={i} className="flex flex-col items-center gap-2">
              <span className="flex h-15 w-15 rounded-full border border-white/20 bg-white/10" />
              <span className="h-[18px] w-12 rounded bg-white/15" />
            </div>
          ))}
        </div>
       </div>
      </div>
      <div className="bg-card @container flex min-h-0 flex-1 flex-col overflow-hidden">
        <RowFallback />
      </div>
    </div>
  );
}
