"use client";

// The open place tab, for every shell component (MESITA-5661). The frame
// (BusinessShell) hands down the flags the server answered; `usePlaceTab()`
// reads the address through `placeTabFromPathname`, where the flag is
// checked once. Outside the frame every flag reads as off.

import { createContext, useContext } from "react";
import { usePathname } from "next/navigation";
import { CAPABILITY_DEFAULTS, placeTabFromPathname, type Capabilities, type PlaceTab, type PlaceTabFlags } from "@/lib/routes";

const Flags = createContext<PlaceTabFlags>({ bids: false });

export const PlaceTabFlagsProvider = Flags.Provider;

/** Which place tab the address shows, or null. */
export function usePlaceTab(): PlaceTab | null {
  return placeTabFromPathname(usePathname() ?? "", useContext(Flags));
}

/** The flags the server answered, for a component that lists tabs. */
export function usePlaceTabFlags(): PlaceTabFlags {
  return useContext(Flags);
}

/** Mesita's capabilities (MESITA-7700), as the server answered; the defaults
 *  outside the frame. */
export function useCapabilities(): Capabilities {
  return useContext(Flags).capabilities ?? CAPABILITY_DEFAULTS;
}
