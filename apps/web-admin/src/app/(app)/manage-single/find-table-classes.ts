// Single Place › Find › the results table's shared classes: the group edge,
// the pin and the frame.

/** The thin line between column groups. */
export const GROUP_EDGE = "border-border border-l";
/** Place stays put while the other columns scroll. This table can be wider
 *  than the pane, so the shared sticky classes (which let go at `sm`) would
 *  unpin the name. */
export const PIN_PLACE_HEAD = "sticky left-0 z-20 bg-[color-mix(in_oklab,var(--color-muted)_30%,var(--color-card))]";
export const PIN_PLACE_CELL = "sticky left-0 z-10 bg-card";

/** The table's card: bled to the Find card's edges on a phone (exactly its
 *  `p-4`, so nothing pokes past the card at 375 px), a rounded card from
 *  640px. */
export const FIND_TABLE_FRAME =
  "border-border bg-card -mx-4 mt-5 overflow-hidden border-y sm:mx-0 sm:rounded-2xl sm:border";
