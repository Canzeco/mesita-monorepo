"use client";

import { createContext, useContext } from "react";

// HOME'S CATALOG AS ONE COLUMN (MESITA-6494, Pato 2026-12-09: "make one
// column to show stuff, left box and right box"): true inside the column
// beside the map, where the catalog draws the phone's rows (the photo box
// left, the info box right with Reserve · Buy Credits · Like · Share) one
// under another at every width, never the wide grid of cards.
export const CatalogColumn = createContext(false);

export function useCatalogColumn(): boolean {
  return useContext(CatalogColumn);
}
