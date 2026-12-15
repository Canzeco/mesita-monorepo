// Single Place › Find › the results table's shared classes: the group edge,
// the head and cell look of the Place States columns, the pins and the frame.

/** The thin line between column groups. */
export const GROUP_EDGE = "border-border border-l";
/** The kit's head and cell look, for the Place States columns, which
 *  PlaceStateHeads/PlaceStateCells draw as their own th/td. */
export const STATE_HEAD = "text-muted-foreground h-10 px-3 text-left align-middle type-label font-semibold whitespace-nowrap";
/** On and Place stay put from `sm`. This table is wider than the pane at
 *  every breakpoint, so the shared sticky classes (which let go at `sm`)
 *  would unpin the name. On is a fixed 9rem and hides below `sm`; Place
 *  starts where it ends, and at the left edge on a phone. */
const PIN_HEAD_BG =
  "z-20 bg-[color-mix(in_oklab,var(--color-muted)_30%,var(--color-card))]";
const PIN_CELL_BG = "z-10 bg-card";
export const PIN_HELD_HEAD = `hidden sticky left-0 w-36 min-w-36 max-w-36 sm:table-cell ${PIN_HEAD_BG}`;
export const PIN_PLACE_HEAD = `sticky left-0 sm:left-36 ${PIN_HEAD_BG}`;
export const PIN_HELD_CELL = `hidden sticky left-0 w-36 min-w-36 max-w-36 sm:table-cell ${PIN_CELL_BG}`;
export const PIN_PLACE_CELL = `sticky left-0 sm:left-36 ${PIN_CELL_BG}`;

/** The table's card: bled to the Find card's edges on a phone (exactly its
 *  `p-4`, so nothing pokes past the card at 375 px), a rounded card from
 *  640px. */
export const FIND_TABLE_FRAME =
  "border-border bg-card -mx-4 mt-5 overflow-hidden border-y sm:mx-0 sm:rounded-2xl sm:border";

/** Place States cells: the kit's cell look (PlaceStateCells draws its own td). */
export const STATE_CELL = "px-3 py-2.5 align-middle whitespace-nowrap";
