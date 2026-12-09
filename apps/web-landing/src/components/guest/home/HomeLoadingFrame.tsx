import { RowFallback } from "./DiscoverFallback";
import { Skeleton } from "./Skeleton";

// HOME'S LOADING FRAME (MESITA-5317: the real frame, only data grey):
// CatalogRails' bands, block for block (MESITA-6480): the top bar with the
// lens switch in its real words and the location box, the families row of
// chips, then the cards. A plain module, so a server loading.tsx can draw
// it; the words are English here (the lens words land with the screen).
const LENS_WORDS = ["Nearby", "Popular", "Social"] as const;

export function HomeLoadingFrame() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy>
      <p role="status" className="sr-only">
        Loading Home
      </p>
      <div className="bg-card flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-2 lg:px-6 lg:pt-5">
        <div className="bg-muted flex w-full gap-1 rounded-[14px] p-1 sm:w-auto">
          {LENS_WORDS.map((label, i) => (
            <span
              key={label}
              className={
                i === 0
                  ? "bg-card text-foreground flex h-10 flex-1 items-center justify-center rounded-[10px] px-4 text-sm font-semibold shadow-sm sm:flex-none"
                  : "text-muted-foreground flex h-10 flex-1 items-center justify-center rounded-[10px] px-4 text-sm font-medium sm:flex-none"
              }
            >
              {label}
            </span>
          ))}
        </div>
        <Skeleton className="h-10 w-36 rounded-[18px]" />
      </div>
      <div className="bg-card border-border flex shrink-0 items-center gap-2 overflow-hidden border-b pt-1 pb-3 pl-4 lg:pl-6">
        {["w-10", "w-14", "w-26", "w-18", "w-14", "w-22", "w-20", "w-18", "w-16"].map((w, i) => (
          <Skeleton key={i} className={`h-10 shrink-0 rounded-full ${w}`} />
        ))}
      </div>
      <div className="bg-card @container flex min-h-0 flex-1 flex-col overflow-hidden">
        <RowFallback />
      </div>
    </div>
  );
}
