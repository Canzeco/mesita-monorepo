// The kit's only class-string module (MESITA-3948). Every other file in the
// console takes chrome from a kit component; these strings exist for the few
// places a component cannot reach (a sticky table column, the rail's ring).

/** Keyboard focus: a 2px ring offset from the surface. Every kit control. */
export const FOCUS_RING_CLASS =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** The same ring on a dark surface (the rail): the offset takes the surface's
 *  colour, because `background` would draw a pale halo around it. */
export const FOCUS_RING_ON_DARK_CLASS =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-foreground";

/** A 44px hit area around a smaller visual control, drawn by `::after`: 44px
 *  tall, and at least 44px wide, so a 32px icon button (the phone's menu and
 *  close buttons) is a full touch target in both directions. */
export const TOUCH_TARGET_CLASS =
  "relative after:absolute after:top-1/2 after:left-1/2 after:h-11 after:w-full after:min-w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']";

/** The card surface, the design system's SectionCard (MESITA-7627): white, a
 *  22px corner, no border and no shadow on the grey page. */
const CARD_SURFACE_CLASS = "bg-ds-paper rounded-ds-xl";

/** A card's box: the surface, 20px in. */
export const CARD_CLASS = `${CARD_SURFACE_CLASS} p-ds-xl`;

/** A box inside a card: on white it wears the hairline, a 16px corner, 16px in, no fill of its own. */
export const INSET_CLASS = "border-ds-separator rounded-ds-lg border p-ds-lg";

/** Popovers, map overlays and the confirm dialog: the system's Window, white
 *  with a 22px corner and the float shadow, the only one that floats. */
export const OVERLAY_SURFACE_CLASS = "bg-ds-paper rounded-ds-xl shadow-ds-float";

/** The phone drawer that holds the rail: the float shadow only, no radius or border. */
export const DRAWER_SURFACE_CLASS = "shadow-ds-float";

/** One skeleton bone: the system's Skeleton, a still fill-strong shape with a 12px corner. */
export const BONE_CLASS = "bg-ds-fill-strong rounded-ds-md";

/**
 * The identity column of a wide record table, pinned to the left edge while
 * the fact columns scroll past it on a phone, on paper with a hairline at its
 * right (the DataTable's sticky first column). Static again from `sm`.
 */
export const STICKY_COL_HEAD =
  "border-ds-separator bg-ds-paper sticky left-0 z-20 border-r sm:static sm:border-r-0 sm:bg-transparent";

export const STICKY_COL_CELL =
  "border-ds-separator bg-ds-paper sticky left-0 z-10 border-r sm:static sm:border-r-0 sm:bg-transparent";

/**
 * The sticky jump bar of a long page (Multiple Places, Discovery): opaque,
 * edge to edge of the pane, a hairline under it. The caller adds its z-index.
 * `top-0`: the phone topbar is a sibling of the scrolling <main>, not a row
 * inside it.
 */
export const JUMP_BAR_CLASS =
  "border-ds-separator bg-ds-page sticky top-0 -mx-4 mb-4 border-b px-4 py-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8";

/** One chip of the jump bar: the design system's Chip, a 36px capsule, grey at
 *  rest, 15px semibold. */
export const JUMP_CHIP_CLASS =
  "bg-ds-fill text-ds-ink active:opacity-ds-pressed inline-flex min-h-9 items-center gap-ds-sm rounded-ds-full px-ds-lg text-ds-subhead font-semibold";

/** The chip's step number: a small white disc. */
export const JUMP_CHIP_NUMBER_CLASS =
  "bg-ds-paper text-ds-muted text-ds-caption-2 inline-flex h-5 w-5 items-center justify-center rounded-ds-full font-semibold tabular-nums";
