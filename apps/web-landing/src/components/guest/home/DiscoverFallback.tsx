import { Skeleton } from "./Skeleton";
import { CARD_PHOTO, ROW_LIST } from "./place-grid-classes";

// HOME › PLACES WHILE ITS POOL LOADS (Pato, MESITA-2701: "the placeholders
// must be similar to the page you are loading, like the sizes"): the cards
// CatalogRails draws (MESITA-6480: photo on top, the name and three fact
// lines under it), so nothing moves when the places land.

function PlaceCardSkeleton() {
  return (
    <li className="flex min-w-0 list-none flex-col gap-3">
      <Skeleton className={CARD_PHOTO} />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    </li>
  );
}

/** Home while its pool loads: eight cards, about a desktop screen of them. */
export function RowFallback() {
  return (
    <div aria-busy>
      <ul aria-hidden className={ROW_LIST}>
        {Array.from({ length: 8 }, (_, i) => (
          <PlaceCardSkeleton key={i} />
        ))}
      </ul>
    </div>
  );
}
