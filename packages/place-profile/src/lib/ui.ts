/**
 * THE ONE LABELLED BUTTON on the place screen: 44px (the touch floor),
 * rounded-lg, 14px semibold (the body and chip size), one line. The action
 * row's Reserve and Directions, Location's Google Maps and Ask Uber, and
 * every Links button wear it; each adds only its own fill. Its icon is
 * PLACE_BUTTON_ICON_CLASS (16px).
 */
export const PLACE_BUTTON_CLASS =
  "inline-flex h-11 min-w-0 items-center justify-center gap-ds-sm rounded-ds-lg px-3 text-ds-subhead font-semibold whitespace-nowrap transition active:scale-[0.99]";

/** The glyph inside a PLACE_BUTTON_CLASS button. */
export const PLACE_BUTTON_ICON_CLASS = "h-4 w-4 shrink-0";

/**
 * THE PLACE PROFILE'S SCALE: the colors, fonts, sizes and spacings of the
 * place screen, in one file. Inter only on the place screen (an <h3> would
 * otherwise inherit the app's serif display face), and no host utility: this
 * package draws plain Tailwind values and does not depend on host CSS. The
 * one host hook left is `scrollbar-thin-dark` on the screen's scroller: a
 * host without it shows the native one. Achromatic (a brand's own logo is
 * the only colour).
 *
 * THE RADIUS LADDER:
 *   card      rounded-xl (12px), p-4, 12px inside; the gift cards on Rewards
 *             are cards too
 *   inside    rounded-lg: every button, tile, list, map and icon box inside
 *             a card; the one labelled button above is one of these
 *   pill      rounded-md: a small badge on a tile or card,
 *             a 20px mark; never a card's or a button's corner
 *   screen    the empty-state tile (PLACE_EMPTY_ICON_CLASS) is a screen-level
 *             element and keeps rounded-xl; inside a Box the caller adds
 *             rounded-lg
 * Type: 12 (meta, pill) · 13 (chip, strip) · 14 (body, button) · 16 (title)
 * · 18 (screen title) · 24 (PLACE_FIGURE_CLASS, the one big number). A
 * component never adds a size of its own.
 * Spacing: 16px sides; 16px under the sticky strip (12 + the strip's mb-1,
 * ProfileActions.tsx); 12px between cards. One row literal lives outside
 * this file: HOURS_ROW_CLASS in location-hours.tsx, next to the summary and
 * tile constants the skeleton already reads.
 */
/** A card's title: sentence case, 16px semibold ink. */
export const PLACE_TITLE_CLASS =
  "text-foreground font-sans text-ds-callout font-semibold tracking-tight";
/** Prose and primary facts inside a card: 14px ink. */
export const PLACE_BODY_CLASS = "text-foreground text-ds-subhead leading-relaxed";
/** A secondary line: 12px muted. */
export const PLACE_META_CLASS = "text-muted-foreground text-ds-caption-1 leading-snug";
/** Information, never a button: 1px hairline, no fill, 13px on a 30px
 *  chip. Tags and Mesita Families both wear it. */
export const PLACE_OUTLINE_CHIP_CLASS =
  "border-border text-foreground inline-flex h-ds-size-button-small min-w-0 items-center gap-ds-sm rounded-ds-lg border px-ds-sm text-ds-footnote leading-normal font-semibold whitespace-nowrap tabular-nums";
/** A screen-level title (Soon, vote, creating): Inter 18px semibold. */
export const PLACE_SCREEN_TITLE_CLASS =
  "text-foreground font-sans text-ds-body font-semibold tracking-tight";
/** The one big number a card may show (Stats, the no-photo initial): 24px,
 *  one line box, no ink of its own, like PLACE_BUTTON_CLASS carries no fill;
 *  the site adds the colour. */
export const PLACE_FIGURE_CLASS = "text-ds-title-2 leading-none font-semibold tabular-nums";
/** The empty state's tile: a 56px grey square with a 28px ink glyph.
 *  Screen-level, so rounded-xl; a site inside a Box adds rounded-lg, the
 *  ladder's in-card corner. */
export const PLACE_EMPTY_ICON_CLASS =
  "bg-muted text-foreground flex h-14 w-14 items-center justify-center rounded-ds-lg";

/**
 * A block of the place screen that has not loaded yet, sized like what it
 * stands for: the apps' one bone grey (--bone, #e6e6e6 where an app has no
 * token), rounded-lg and still, no pulse anywhere. The skeleton's bones and
 * the top bar's pending name both wear it.
 */
export const PLACE_BONE_CLASS = "bg-ds-fill-strong rounded-ds-lg";

/** An error line inside a card: small, red on a red tint. */
export const ERROR_BOX_CLASS =
  "rounded-ds-lg bg-destructive/10 px-3 py-2 text-ds-caption-1 text-destructive";

/** A map box before its map paints: the map's green. */
export const PLACE_MAP_WAIT_CLASS = "bg-ds-map-park";
