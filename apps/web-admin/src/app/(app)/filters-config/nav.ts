import { CompassIcon } from "@phosphor-icons/react/dist/ssr";

// Discovery — ONE sidebar entry, ONE page (MESITA-2327): seven cards under a
// jump row (Score overlay, Lanes, Timing periods, Feeds, Map, Search bars,
// Social), no subpages. The prefix is frozen: /filters-config. Every retired subpage
// (Modes, Signals, Sources, Matrix, Catalog, Chat, modules) redirects here
// in one hop (next.config.ts).
export const FILTERS_PARENT = {
  href: "/filters-config",
  label: "Discovery",
  Icon: CompassIcon,
} as const;

// Deep link from Crenup and Multiple Places to the Search bars card: what
// Google Search, Create and Find may admit is Discovery's place rules —
// Mesita's place types and the stored Google floors (map.minRating,
// minReviews, minPopularity; 0 = off, no card edits them) — stated in that
// card's "How it works" always-on rules (MESITA-2338). `#s-name` is frozen.
export const DISCOVERY_SEARCH_BARS_HREF = "/filters-config#s-name" as const;
