// Imported from the old guest web for Home on mesita.ai (MESITA-6436). The
// outer corners are the phone card's 22 (apps/mobile radius 2xl).
//
// PLACES 3.0'S BOXES (MESITA-3662, back in MESITA-3762), one source for the
// row card (PlaceRowCard) and its loading silhouette (RowFallback), so the
// places land where the silhouettes stood. A plain module: a server loading
// frame reads these strings too.

/** HOME'S WIDE COLUMN (MESITA-6611): from md every block of Home (the
 *  header's two rows, the cards, the Your place · Referrals pair) sits in one
 *  column, at most 1360px, centred, 24px in at the sides (40px from lg), so
 *  they all share one left and one right edge. */
export const WIDE_COLUMN = "mx-auto w-full max-w-[1360px] px-6 lg:px-10";

/** HOME'S WIDE HEADER BAND (MESITA-6655, Pato 2026-12-10: "the home must be
 *  dark… everything white is shit", then "ship Plum"): from md the search
 *  field, the section pills and the family circles sit on one full-width
 *  plum band (brand-pink-950, #47071f) under the wine top bar; the cards
 *  stay on white. WideHomeHeader and its loading silhouette read it. */
export const WIDE_HEADER_BAND = "hidden shrink-0 bg-[var(--brand-pink-950)] md:block";
/** The band's column: WIDE_COLUMN, 32px over the field and 28px under the
 *  last row. */
export const WIDE_HEADER_COLUMN = `${WIDE_COLUMN} pt-8 pb-7`;

/** HOME'S GRID (MESITA-6480; MESITA-6611's canvas). Below md one column of
 *  phone rows, 8px apart. From md, in WIDE_COLUMN, as many columns of 260px
 *  or more as it holds (four at a 1440px window), 24px between columns and
 *  32px between rows, 28px under the header and 64px at the foot. */
export const ROW_LIST =
  "grid grid-cols-1 content-start gap-2 p-2 md:mx-auto md:w-full md:max-w-[1360px] md:grid-cols-[repeat(auto-fill,minmax(min(260px,100%),1fr))] md:gap-x-6 md:gap-y-8 md:px-6 md:pt-7 md:pb-16 lg:px-10";

/** The list's scroller is a size container, so the one-place card can step
 *  to photo beside facts on a wide centre (`@[640px]:`). */
export const ROW_SCROLLER = "@container";

/** A card's photo (MESITA-6611's canvas): 4:3, 18px corners, on top of its
 *  facts. PlaceRowCard and its loading silhouette read it, so both move
 *  together. */
export const CARD_PHOTO = "bg-muted relative block aspect-[4/3] w-full overflow-hidden rounded-[18px]";

/** The grid card's buttons (MESITA-6611's canvas): 44px round pills. Reserve
 *  · Discounts and Like · Share read it, and so do their silhouettes. The
 *  phone row and Search keep CARD_BUTTON_BOX. */
export const GRID_BUTTON_BOX = "h-11 rounded-full";

/** SEARCH'S RAIL CARD keeps the phone's row (below): the two squares side
 *  by side, touching: one card (Pato, MESITA-3664:
 *  "unify the left image with the right box … making the adjacent borders
 *  squared"). */
export const ROW_PAIR = "grid grid-cols-2";

/** The photo (never 4:3 here, MESITA-3675): 16px corners on the outer side
 *  only, stretched to the info box's height (a square, or taller when the
 *  facts need it, MESITA-3665). */
export const ROW_PHOTO =
  "bg-muted relative min-h-full overflow-hidden rounded-l-[22px]";

/** the info box: a soft fill, 8px inside, 16px corners on the outer side
 *  only, the buttons pinned to its bottom so every row's buttons line up.
 *  The photo's square is the minimum (ROW_PHOTO); this side grows with its
 *  facts and its buttons (MESITA-5024). An aspect-ratio on this box held
 *  the height and laid Save · Share on the bottom border. ONE 8px step on
 *  every side (Pato, MESITA-5062: "bottom and lateral margins of share and
 *  save buttons must be the same"); the Premier pill sits the same step in
 *  from the photo's top-left corner. */
// bg-muted/80 (Pato, MESITA-3810: "a bit lighter again"): between
// MESITA-3805's bg-muted ("its too light") and the bg-muted/60 before it.
// WHITE WITH A BORDER (Pato, 2026-11-18, MESITA-4432: "remove gray boxes.
// only white. white background for items with borders"): no grey fill; a
// hairline on the three outer sides, none where it meets the photo.
export const ROW_INFO =
  "bg-card border-border relative flex min-w-0 flex-col gap-2 rounded-r-[22px] border border-l-0 p-2";

/** Save · Share side by side, 8px apart. CardActions and the cards'
 *  loading silhouettes read this one string (MESITA-2701). */
export const CARD_ACTIONS_ROW = "grid grid-cols-2 gap-2";

/** A card button's box: 32px tall to the eye (MESITA-2652, MESITA-2661),
 *  the phone's corner 14 (radius lg). The buttons and their loading blocks read this one string
 *  (MESITA-2701). */
export const CARD_BUTTON_BOX = "h-8 rounded-[14px]";

/** The map's places beside the map (MESITA-6494, MESITA-6496): one column of the phone's
 *  rows at every width. */
export const ROW_COLUMN = "grid grid-cols-1 content-start gap-3 p-4";
