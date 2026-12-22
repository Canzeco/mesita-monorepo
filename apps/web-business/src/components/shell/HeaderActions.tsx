"use client";

// A page's actions in the page header, top right (MESITA-4555, Pato: "IN THE
// HEADER, NOT THE BODY"). PlaceTabTitle renders the slots; a page portals its
// buttons into it, so the layout's header stays one component.
import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

export const HEADER_ACTIONS_ID = "place-header-actions";
/** The header's first control slot, where an Activity page puts its period (MESITA-7676). */
export const PERIOD_SLOT_ID = "performance-period";

const noop = () => () => {};

export function HeaderActions({ children, slotId = HEADER_ACTIONS_ID }: { children: React.ReactNode; slotId?: string }) {
  const slot = useSyncExternalStore(
    noop,
    () => document.getElementById(slotId),
    () => null,
  );
  return slot ? createPortal(children, slot) : null;
}
