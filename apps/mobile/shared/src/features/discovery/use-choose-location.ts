import { trackEvent } from "@/lib/track";
import { useT } from "@/lib/i18n/useT";

import { ADDRESS_WORD } from "./components/saved-addresses-list";
import { useActiveLocation } from "./location-context";
import { type Point } from "./model";
import { type SavedAddress } from "./saved-addresses";

/** How the guest chose, for location_gate_chosen (the deleted web guest app's lastChoiceSource). */
export type ChoiceSource = "device" | "city" | "saved";

/** Makes a choice the place Home looks from: the Location page and its Save
 *  an address page (MESITA-6940) choose the same way. */
export function useChooseLocation() {
  const t = useT();
  const { location, choose } = useActiveLocation();
  const pick = (point: Point, name: string, source: ChoiceSource, savedId?: string) => {
    // Measured (MESITA-4542): the first point this guest ever chose, and how.
    if (location === null) trackEvent("location_gate_chosen", { source });
    choose(savedId ? { ...point, name, savedId } : { ...point, name });
  };
  const pickSaved = (a: SavedAddress) => pick({ lat: a.lat, lng: a.lng }, t(ADDRESS_WORD[a.kind]), "saved", a.id);
  return { location, choose, pick, pickSaved };
}
