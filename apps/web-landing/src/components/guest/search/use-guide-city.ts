"use client";

// THE GUIDE'S CITY AND ITS ADDRESS (MESITA-8167). One fact, "the map is on this
// city", decides the heading, the lit pill, the field, the phone's city button
// and the tab's title. The address says a city too, `/discover/<city>`, and
// changes only on a pick, in place (`replaceState`), so the map, the filter and
// the scroll stay. While a place is open over the map the pathname is the
// place's: the Guide keeps the address it had.

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { useActiveLocation } from "@/lib/active-location";
import { cityById, type City } from "@/lib/cities";
import { cityHref, DEFAULT_CITY_ID, guideAddress } from "@/lib/guide-address";
import { useT } from "@/i18n/useT";

/** The city the Guide opens on, the same on the server and in the browser: the
 *  address's, else the one an older visit stored on the device (MESITA-8179),
 *  else Monterrey when it holds no point of its own, else none. */
function openingCity(
  addressCityId: string | null,
  chosen: ReturnType<typeof useActiveLocation>,
  waited: boolean,
): City | null {
  if (addressCityId) return cityById(addressCityId);
  if (chosen?.kind === "city") return cityById(chosen.key.replace("city:", ""));
  return chosen?.kind === "distrito" && !waited
    ? cityById(DEFAULT_CITY_ID)
    : null;
}

export function useGuideCity(chosen: ReturnType<typeof useActiveLocation>) {
  const t = useT();
  const here = guideAddress(usePathname() ?? "/");
  // The Guide's own address: the last one seen, null when it never had one (it
  // is the background of a place opened at its own address).
  const [address, setAddress] = useState(here);
  if (
    here &&
    (here.cityId !== address?.cityId || here.spanish !== address.spanish)
  )
    setAddress(here);

  // "Here" from an older visit still waits for the device: whatever it ends
  // in, the map opens as it always did for it.
  const [waited, setWaited] = useState(chosen === null);
  if (chosen === null && !waited) setWaited(true);
  const opening = openingCity(address?.cityId ?? null, chosen, waited);

  // The city the map was last sent to, null once the visitor moves it away,
  // undefined until either.
  const [sent, setCity] = useState<City | null | undefined>(undefined);
  const city = sent === undefined ? opening : sent;

  const named = city && address?.cityId === city.id ? city : null;
  const heading = !address
    ? undefined
    : named
      ? { city: named.name }
      : ("guide" as const);

  // The page's own title came with its first address; from then on the tab
  // follows the map.
  const title = named
    ? t("guest.title.city", { city: named.name })
    : t("guest.title.discover");
  const onGuide = here !== null;
  useEffect(() => {
    if (onGuide) document.title = `${title} · Mesita`;
  }, [onGuide, title]);

  const spanish = address?.spanish ?? false;
  return {
    city,
    setCity,
    opening,
    heading,
    hrefOf: (c: City) => cityHref(c.id, spanish),
    addressCityId: address ? address.cityId : undefined,
  };
}

/** A pick takes the city's address, in the language the address is in; a
 *  place's page behind which the Guide is only the background keeps its own.
 *  An address that changes by itself (Back, or Guide in the menu, while this
 *  map stays) sends the map to its city, Monterrey on plain `/discover`. */
export function useCityAddress(
  addressCityId: string | null | undefined,
  goTo: (city: City) => void,
): (city: City) => void {
  const followed = useRef(addressCityId);
  useEffect(() => {
    if (addressCityId === undefined || addressCityId === followed.current)
      return;
    followed.current = addressCityId;
    const next = cityById(addressCityId ?? DEFAULT_CITY_ID);
    if (next) goTo(next);
  }, [addressCityId, goTo]);
  return (city) => {
    const at = guideAddress(window.location.pathname);
    if (at && at.cityId !== city.id) {
      followed.current = city.id;
      window.history.replaceState(null, "", cityHref(city.id, at.spanish));
    }
    goTo(city);
  };
}
