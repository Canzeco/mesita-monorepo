// THE WIDE PLACE SCREEN (MESITA-8176, Pato 2026-12-30: a place opens wide over
// the map, not as a phone-sized window). An opt-in: a host passes `wide` to
// PlaceProfile (the guest web), and from lg the same parts are laid out in two
// columns. Without it nothing here applies; below lg only the photos' shape.
//
//   | photo  name            | tabs                    (x) |
//   |        Premier Partner |-----------------------------|
//   | facts                  | the open tab's boxes, two   |
//   | five tiles             | columns in Overview, on     |
//   | Reserve, Prepay        | their own scroll            |
//   | the host's foot        |                             |
//
// CSS ALONE, ONE SET OF PARTS. The screen's root becomes the grid and the
// wrappers between it and the parts become `contents`, so the parts are its
// cells. Nothing is drawn twice for a screen reader: what only one layout
// shows is display:none in the other.
//
// A SHORT WINDOW: the left column can be taller than the window, so the root
// scrolls; the right column is sticky and exactly the window's height (100cqh,
// the root being a size container), so it stays put.
//
// The skeleton reads these same classes, so nothing moves when data lands.

/** Both columns' first and last row: a cell the root's full height. */
const RIGHT = "lg:sticky lg:col-start-3 lg:row-start-1 lg:row-end-[-1]";
const LEFT = "lg:col-start-1 lg:col-end-3";

export const WIDE = {
  /** The screen: photo column, rest of the left side (40% in all), right side.
   *  With no tags the name is centred beside the photo.
   *  Rows: name · tags · facts · tiles · buttons · room · foot. */
  root: "lg:grid lg:grid-cols-[7.75rem_minmax(0,calc(40%_-_7.75rem))_minmax(0,1fr)] lg:grid-rows-[auto_auto_auto_auto_auto_1fr_auto] lg:overflow-y-auto lg:bg-card lg:[container-type:size] lg:[&:not(:has([data-profile-tags]))_h1]:row-end-3 lg:[&:not(:has([data-profile-tags]))_h1]:self-center",
  /** A wrapper that is only a wrapper in this layout. */
  contents: "lg:contents",
  /** Drawn only below lg, or only from lg. */
  narrowOnly: "lg:hidden",
  photo: "lg:col-start-1 lg:row-start-1 lg:row-end-3 lg:mt-5 lg:ml-5",
  name: "lg:col-start-2 lg:row-start-1 lg:justify-start lg:self-end lg:pt-5 lg:pr-5 lg:text-ds-title-2",
  nameText: "lg:line-clamp-2 lg:break-words lg:whitespace-normal",
  tags: "hidden lg:col-start-2 lg:row-start-2 lg:mt-2 lg:flex lg:flex-wrap lg:content-start lg:gap-2 lg:self-start lg:pr-5",
  facts: `${LEFT} lg:row-start-3 lg:mt-4 lg:px-5`,
  tiles: `${LEFT} lg:row-start-4 lg:mt-4 lg:px-5`,
  buttons: `${LEFT} lg:row-start-5 lg:mt-4 lg:border-b-0 lg:px-5 lg:pb-0`,
  foot: `${LEFT} lg:row-start-7 lg:p-5`,
  /** The round close, over the tabs' right end. */
  close: `${RIGHT} lg:top-1.5 lg:z-30 lg:mt-1.5 lg:mr-2.5 lg:self-start lg:justify-self-end lg:bg-muted lg:hover:bg-ds-fill-strong`,
  tabs: `${RIGHT} lg:top-0 lg:z-20 lg:h-14 lg:self-start lg:border-l lg:pl-2 lg:pr-16`,
  /** The open tab's own scroller, under the 56px tabs. */
  boxes: `${RIGHT} lg:top-14 lg:mt-14 lg:h-[calc(100cqh_-_3.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:border-l lg:border-border lg:bg-background lg:p-4 lg:scrollbar-thin-dark`,
  /** Overview's boxes, side by side where two of 17rem fit. */
  columns: "lg:grid lg:grid-flow-dense lg:content-start lg:grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]",
  /** A box across both columns. */
  across: "lg:col-span-full",
  /** The photos: a whole square would fill the window, from md too. */
  photos: "md:aspect-[16/9]",
  /** Location beside Hours: its map grows to the row's height. */
  map: "lg:h-auto lg:min-h-36 lg:flex-1",
  stacked: "lg:grid-cols-1",
} as const;
