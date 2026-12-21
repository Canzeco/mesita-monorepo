// Imported from the old guest web's header-classes.ts (f89818baa^; MESITA-6438).
//
// Search header's one token set. NO BAND (Pato, 2026-11-23, MESITA-4799: "I
// want to make the searchbar background transparent" … "put the askai button
// joined to the searchbar"; MESITA-3019 had a white band, MESITA-3009 a
// separate Ask AI): the map runs to the screen top, and the bar and
// the chips are white floating pills with one shadow.
//
// The border stays as `border-transparent` so keyboard focus can darken it
// without the control shifting a pixel.
//
//   [ ⌖ │ ⚲ Search places…      │ ✦ AI ]   ← SEARCH_BAR (locate + SearchBar + Ask AI)
//   (▦ Menu) (All) (○ Coffee) …            ← the chips
//
// 1.5 TO 1 (Pato, 2026-11-23, MESITA-4811: "1.5 and 1 is the best"): the
// bar 48px, the chips 32px. LOCATE IS THE BAR'S LEFT END (Pato, MESITA-4814:
// "left of the searchbar but joined … similar to the ai button").
//
// FROM md, THE ROUND 4 BOARD (MESITA-6571, R4Search): the bar is a 46px soft
// grey field (#f4f4f4, radius 14, no border, no shadow; focus rings it), the
// chips 34px white pills with a #d6d6d6 hairline, 13px semibold, the picked
// one ink. The phone keeps the floating pills above.
//
// A leaf module with no imports, so Home's header can adopt it later.

/** ONE TYPE AND ONE ICON SIZE across the header (Pato, MESITA-3023:
 *  "standarize the fonts and sizes"): every label and the bar's text are
 *  14px semibold; every icon is 16px at stroke 2, lit or not. */
export const HEADER_TEXT = "text-[15px]/5 font-semibold";
export const HEADER_ICON = "h-4 w-4 shrink-0";
export const HEADER_ICON_STROKE = 2;

/** The floating surface every header control shares: white, and
 *  `shadow-ds-float`, Google Maps' lift (MESITA-2998: the one-off soft shadow
 *  before it barely read over a pale map). */
const FLOAT = "bg-card text-foreground shadow-ds-float";

/** Search's bar on the map: a white floating pill holding locate, the
 *  query field and Ask AI (MESITA-4814). `overflow-hidden` clips both ends
 *  to the pill's round corners. */
export const SEARCH_BAR = `${FLOAT} border-transparent focus-within:border-foreground flex h-12 min-w-0 items-stretch overflow-hidden rounded-full border transition-colors md:bg-soft md:h-[46px] md:rounded-ds-sm md:border-0 md:shadow-none md:focus-within:ring-2 md:focus-within:ring-foreground/15`;
