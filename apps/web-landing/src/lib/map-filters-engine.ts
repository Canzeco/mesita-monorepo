// Map filters, Search only (imported from the old guest web's
// lib/map-filters-engine.ts, f89818baa^; MESITA-6438): the family chips, All
// or ONE family (MESITA-2412). The visitor never picks a source, and How many
// and the Map's Popularity root are the operator's, Admin › Discovery.
//
// The SERVER is the one selector (MESITA-1699 law kept): SearchClient (its
// catalog load, use-catalog-load.ts) posts the family keys to
// consumer-places-list and paints what comes back.

import type { FamilyKey } from "@/lib/place-families";

/** Search's two non-family modes, as on Home (MESITA-4592). The web has
 *  neither: a stored one reads as none (use-map-filters.ts). */
export type MapSpecial = "saved" | "nearby";

export type MapFilters = {
  /** Families: the guest families; empty = All. */
  familyKeys: FamilyKey[];
  /** Always null on the web. */
  special: MapSpecial | null;
};

export const MAP_FILTER_DEFAULTS: MapFilters = {
  familyKeys: [],
  special: null,
};
