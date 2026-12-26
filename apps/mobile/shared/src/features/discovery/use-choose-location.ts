import { useT } from "@/lib/i18n/useT";

import { ADDRESS_WORD } from "./components/saved-addresses-list";
import { useActiveLocation } from "./location-context";
import { type Point } from "./model";
import { type SavedAddress } from "./saved-addresses";

/** Makes a choice the place Home looks from: the Location page and its Save
 *  an address page (MESITA-6940) choose the same way. */
export function useChooseLocation() {
  const t = useT();
  const { location, choose } = useActiveLocation();
  const pick = (point: Point, name: string, savedId?: string) =>
    choose(savedId ? { ...point, name, savedId } : { ...point, name });
  const pickSaved = (a: SavedAddress) => pick({ lat: a.lat, lng: a.lng }, t(ADDRESS_WORD[a.kind]), a.id);
  return { location, choose, pick, pickSaved };
}
