import { unstable_cache } from "next/cache";
import { after } from "next/server";
import { cache } from "react";

import {
  askNearbyCatalog,
  cleanNearbyPlaces,
} from "@/components/guest/search/catalog-api";
import { boxBounds } from "@/components/guest/search/search-utils";
import { allPlaces } from "@/lib/all-places";
import type { Place } from "@/lib/api/places";
import { cityById, cityCircleBox } from "@/lib/cities";
import { cityCounts } from "@/lib/guide-cities";
import { siteCapabilities } from "@/lib/site-capabilities";
import { serverSupabase } from "@/lib/supabase/server";

// WHAT THE GUIDE'S PAGES SEND IN THEIR HTML (MESITA-8167): a city's first
// list, so a search engine reads the places and their links, and how many
// places each city has. Server only.
//
// A PAGE NEVER WAITS ON THE BACKEND FOR LONG AND NEVER FAILS WITH IT: each
// read has 1.5 s. Past it, or when it fails, the page answers without it and
// the browser loads the list as it always did. The read goes on behind the
// answer, so the next visitor has it. Only a good answer is kept.

/** The first list of one city, painted before the browser's own read. */
export type CitySeed = { cityId: string; places: Place[] };

const TIMEOUT_MS = 1500;
const KEPT_SECONDS = 3600;
/** The cache answers with an old entry first and refreshes behind it, so on a
 *  quiet page an entry can be any age: past a day it counts as none. */
const TOO_OLD_MS = 24 * 3600 * 1000;
/** After a failure, how long the page does not even ask. */
const REST_MS = 30_000;

/** The card's own fields: the texts, the tags and the other photos would
 *  double the page for nothing. The browser's read brings them. */
function slim(place: Place): Place {
  const out = { ...place, photos: place.photos?.slice(0, 1) ?? [] };
  out.story = null;
  out.pitch = null;
  // A Premier view is counted from the live answer only.
  delete out.ad;
  for (const key of [
    "description",
    "google_tags",
    "google_types",
    "tags",
    "source_sync",
  ])
    delete (out as Record<string, unknown>)[key];
  return out;
}

/** Mesita's own rows as the server answered them: what is hidden today is taken off
 *  when the page is drawn, not when they are kept. */
const cityPlaces = unstable_cache(
  async (cityId: string): Promise<{ at: number; places: Place[] }> => {
    const city = cityById(cityId);
    if (!city) throw new Error("no such city");
    const answer = await askNearbyCatalog(
      serverSupabase(),
      { lat: city.lat, lng: city.lng },
      boxBounds(cityCircleBox(city)),
    );
    if (!Array.isArray(answer.places)) throw new Error("no places in the answer");
    return {
      at: Date.now(),
      places: answer.places.filter((p) => !p.id.startsWith("g:")).map(slim),
    };
  },
  ["guide-city", "v1"],
  { revalidate: KEPT_SECONDS },
);

const restUntil = new Map<string, number>();

async function inTime<T extends { at: number }>(
  name: string,
  read: () => Promise<T>,
): Promise<T | null> {
  if (Date.now() < (restUntil.get(name) ?? 0)) return null;
  const answer = read().then(
    (value) => {
      restUntil.delete(name);
      return value;
    },
    (err: unknown) => {
      restUntil.set(name, Date.now() + REST_MS);
      console.error(
        `[guide] ${name} failed:`,
        err instanceof Error ? err.message : String(err),
      );
      return null;
    },
  );
  // Let it finish, and be kept, after a page that did not wait for it.
  after(() => answer);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), TIMEOUT_MS);
  });
  const value = await Promise.race([answer, late]);
  clearTimeout(timer);
  return value && Date.now() - value.at < TOO_OLD_MS ? value : null;
}

/** A city's first list, or null when there is none in time. `cityId` is one of
 *  ours: the page checked it. */
export async function citySeed(cityId: string): Promise<CitySeed | null> {
  const [kept, on] = await Promise.all([
    inTime(`city ${cityId}`, () => cityPlaces(cityId)),
    siteCapabilities(),
  ]);
  return kept ? { cityId, places: cleanNearbyPlaces(kept.places, on) } : null;
}

/** How many places each city has, or null when unknown. Once per request: the
 *  page and its metadata agree. */
export const placesPerCity = cache(
  async (): Promise<Map<string, number> | null> => {
    const kept = await inTime("all places", allPlaces);
    return kept ? cityCounts(kept.places) : null;
  },
);
