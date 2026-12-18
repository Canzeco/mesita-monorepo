import { CompassIcon } from "@phosphor-icons/react/dist/ssr";

// Discovery — ONE sidebar entry, ONE page (MESITA-2327): seven cards under a
// jump row (Score overlay, Lanes, Feeds, Map, Search bars,
// Social), no subpages. The prefix is frozen: /filters-config. Every old subpage
// URL (Modes, Signals, Sources, Matrix, Catalog, Chat, modules) redirects here
// in one hop (next.config.ts).
export const FILTERS_PARENT = {
  href: "/filters-config",
  label: "Discovery",
  Icon: CompassIcon,
} as const;

// Deep link from Crenup and Multiple Places to the Search bars card: what
// Google Search, Create and Find may admit is Discovery's place rules —
// Mesita's place types and the stored Google floors (map.minRating,
// minReviews, minPopularity; 0 = off, edited on the Map card since MESITA-7327) — stated in that
// card's "How it works" always-on rules (MESITA-2338). `#s-name` is frozen.
export const DISCOVERY_SEARCH_BARS_HREF = "/filters-config#s-name" as const;
