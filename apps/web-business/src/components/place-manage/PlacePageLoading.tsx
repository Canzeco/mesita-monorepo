import { word } from "@/i18n/word";
// A place page's skeleton while its server data answers (MESITA-5466): cards of
// rows in the shape of Offers' (payments/loading.tsx), with no title bone (the
// place's title stays painted in the layout) and no width of its own (the
// page's column comes from PlaceScroll). Without one, a click inside a place
// kept the old screen up until the new page's Edge Function answered.
// `className` swaps the one column for a page's own layout (General's
// two-column masonry, MESITA-6313).
export function PlacePageLoading({ label, cards, className }: { label: string; cards: readonly number[]; className?: string }) {
  return (
    <div className={className ?? "flex w-full flex-col gap-4 pb-8"} aria-busy="true" aria-label={word("profile.label.loading", { label })}>
      {cards.map((rows, n) => (
        <div key={n} className="border-border bg-card divide-border divide-y rounded-2xl border">
          <div className="flex items-center gap-4 px-5 py-4 sm:px-6">
            <div className="bg-muted size-9 animate-pulse rounded-lg" />
            <div className="bg-muted h-5 w-40 animate-pulse rounded-ds-xs" />
          </div>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex min-h-17 items-center gap-4 px-5 py-3 sm:px-6">
              <div className="bg-muted h-4 flex-1 animate-pulse rounded-ds-xs" />
              <div className="bg-muted h-4 w-24 animate-pulse rounded-ds-xs" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
