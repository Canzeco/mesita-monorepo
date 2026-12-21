import { word } from "@/i18n/word";
// Visits' bones (MESITA-4732; design pass MESITA-5781): the analytics grid,
// then one card of visit rows shaped like the real ones, face · name and
// status · time on the left, the total on the right, how it was paid under
// them, so a chip tap never leaves the old screen painted and nothing jumps
// when the list lands.
export default function Loading() {
  return (
    <div className="flex flex-col gap-4 sm:gap-6" aria-busy="true" aria-label={word("monitor.label.loadingVisits")}>
      <div className="border-border bg-card overflow-hidden rounded-2xl border">
        <div className="-mr-px -mb-px grid grid-cols-2 sm:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className={`border-border border-r border-b px-4 py-4 sm:px-5 ${i >= 6 ? "col-span-2 sm:col-span-1" : ""}`}>
              <div className="bg-muted h-3.5 w-20 animate-pulse rounded-ds-xs" />
              <div className="bg-muted mt-3 h-6 w-16 animate-pulse rounded-ds-xs" />
            </div>
          ))}
        </div>
      </div>
      <div className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 sm:px-5">
            <div className="bg-muted size-8 animate-pulse rounded-full" />
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center gap-2">
                <div className="bg-muted h-4 w-2/5 animate-pulse rounded-ds-xs" />
                <div className="bg-muted h-5 w-20 animate-pulse rounded-full" />
              </div>
              <div className="bg-muted h-3 w-1/3 animate-pulse rounded-ds-xs" />
            </div>
            <div className="bg-muted h-4 w-16 self-start animate-pulse rounded-ds-xs" />
            <div className="bg-muted col-span-2 col-start-2 mt-1 h-3 w-1/2 animate-pulse rounded-ds-xs" />
          </div>
        ))}
      </div>
    </div>
  );
}
