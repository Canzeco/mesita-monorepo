import { Icon } from "@/components/icon";
import { colors } from "@/theme";

import { countryOfCity } from "../cities";
import { type ActiveLocation } from "../model";
import { Flag } from "./flag";

/** WHAT KIND OF PLACE HOME LOOKS FROM (Pato, MESITA-7137), left of its name:
 *  a city wears its country's flag, a saved address a bookmark, Current
 *  location a red pin. */
export function LocationMark({ location }: { location: ActiveLocation }) {
  const country = countryOfCity(location);
  if (location.savedId) return <Icon name="bookmark" size={18} color={colors.ink} fill />;
  if (country) return <Flag country={country} size={20} />;
  return <Icon name="map-pin" size={20} strokeWidth={2.25} color={colors.reserve} />;
}
