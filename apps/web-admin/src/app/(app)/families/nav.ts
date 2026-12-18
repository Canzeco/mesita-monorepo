import { MapTrifoldIcon } from "@phosphor-icons/react/dist/ssr";

// Settings › Places (MESITA-7366, Pato, 2026-12-18: "just one large beutiful
// page"): how a place is filed, built, refreshed and edited by hand, as four
// sections of one page with one Save. It was four tabs for a day
// (MESITA-7364); their addresses forward here (next.config.ts). The route
// stays /families. No chips or tabs over it (MESITA-7369, Pato: "only one
// page, no subpages"): the sections are headings, read top to bottom.
export const PLACE_SETTINGS_HREF = "/families";

export const PLACE_SETTINGS_TITLE = "Places";

export const PLACE_SETTINGS_PARENT = {
  href: PLACE_SETTINGS_HREF,
  label: PLACE_SETTINGS_TITLE,
  Icon: MapTrifoldIcon,
} as const;
