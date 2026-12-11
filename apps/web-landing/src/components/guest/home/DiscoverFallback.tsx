import { Skeleton } from "./Skeleton";
import {
  CARD_ACTIONS_ROW,
  CARD_BUTTON_BOX,
  CARD_PHOTO,
  GRID_BUTTON_BOX,
  ROW_COLUMN,
  ROW_INFO,
  ROW_LIST,
  ROW_PAIR,
  ROW_PHOTO,
} from "./place-grid-classes";

// HOME › PLACES WHILE ITS POOL LOADS (Pato, MESITA-2701: "the placeholders
// must be similar to the page you are loading, like the sizes"): the cards
// CatalogRails draws (MESITA-6480, MESITA-6573: photo on top, the name, two
// fact lines and the buttons under it), so nothing moves when the places land. Below md the
// phone's rows (MESITA-6486): PhoneRowCard's silhouette instead.

/** PhoneRowCard's silhouette, below md only: the photo square, and the info
 *  box with its name, three fact lines and Like · Share at its bottom. */
function PhoneRowSkeleton({ always = false }: { always?: boolean }) {
  return (
    <li className={always ? ROW_PAIR : `${ROW_PAIR} md:hidden`}>
      <div className={ROW_PHOTO}>
        <div aria-hidden className="aspect-square w-full" />
        <Skeleton className="absolute inset-0 h-full w-full rounded-none" />
      </div>
      <div className={ROW_INFO}>
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
        <div className={`mt-auto ${CARD_ACTIONS_ROW}`}>
          <Skeleton className={CARD_BUTTON_BOX} />
          <Skeleton className={CARD_BUTTON_BOX} />
        </div>
      </div>
    </li>
  );
}

/** The grid card's silhouette, from md (MESITA-6611's card): the 4:3
 *  photo, the name, three 14px fact lines and two rows of 44px pills. */
function PlaceCardSkeleton() {
  return (
    <li className="flex min-w-0 list-none flex-col gap-3 max-md:hidden">
      <Skeleton className={CARD_PHOTO} />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-[22px] w-4/5" />
        <Skeleton className="h-[14px] w-1/2" />
        <Skeleton className="h-[14px] w-3/5" />
        <Skeleton className="h-[14px] w-2/5" />
      </div>
      <div className="flex flex-col gap-2">
        {[0, 1].map((row) => (
          <div key={row} className="grid grid-cols-2 gap-2">
            <Skeleton className={GRID_BUTTON_BOX} />
            <Skeleton className={GRID_BUTTON_BOX} />
          </div>
        ))}
      </div>
    </li>
  );
}

/** Home while its pool loads: four phone rows below md, eight cards from md. */
export function RowFallback({ column = false }: { column?: boolean }) {
  if (column)
    return (
      <div aria-busy>
        <ul aria-hidden className={ROW_COLUMN}>
          {Array.from({ length: 4 }, (_, i) => (
            <PhoneRowSkeleton key={i} always />
          ))}
        </ul>
      </div>
    );
  return (
    <div aria-busy>
      <ul aria-hidden className={ROW_LIST}>
        {Array.from({ length: 4 }, (_, i) => (
          <PhoneRowSkeleton key={`p${i}`} />
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <PlaceCardSkeleton key={i} />
        ))}
      </ul>
    </div>
  );
}
