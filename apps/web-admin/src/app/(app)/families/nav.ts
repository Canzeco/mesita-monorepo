import { MapTrifoldIcon } from "@phosphor-icons/react/dist/ssr";
import { EDITION_PARENT } from "../edition-config/nav";
import { CREATION_PARENT, UPRICH_PARENT } from "../enricher-config/nav";

// Settings › Places (MESITA-7364, Pato, 2026-12-18): one rail row for the four
// pages that set how a place is filed, built, refreshed and edited. Each keeps
// its frozen route; the row lights on all of them and the pages share one
// title and this tab row.
export const PLACE_SETTINGS_TABS = [
  { href: "/families", label: "Categories" },
  { href: CREATION_PARENT.href, label: CREATION_PARENT.label },
  { href: UPRICH_PARENT.href, label: UPRICH_PARENT.label },
  { href: EDITION_PARENT.href, label: EDITION_PARENT.label },
] as const;

export const PLACE_SETTINGS_TITLE = "Places";

export const PLACE_SETTINGS_PARENT = {
  href: "/families",
  label: PLACE_SETTINGS_TITLE,
  Icon: MapTrifoldIcon,
  also: ["/enricher-config", EDITION_PARENT.href],
} as const;
