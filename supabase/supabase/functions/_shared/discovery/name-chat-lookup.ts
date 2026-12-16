// THE CHAT AGENT'S NAME LOOKUP (MESITA-7037, split out of name-pipeline.ts):
// one Google Text Search, kept only where Mesita lists the place. And the
// point behind an area's name ("Distrito Tec", MESITA-7163): one more.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readGooglePlacesKey } from "../integrations/google/google-places.ts";
import type { GeneralConfig } from "./discovery-config.ts";
import type { MapConfig } from "./discovery-map-config.ts";
import {
  applyGeneralGateQuery,
  type GeneralGateQuery,
} from "./discovery-general-gate.ts";
import { fetchTextSearch, LISTED_COLUMNS, type ListedRow } from "./name-pipeline-google.ts";
import { readPlaces } from "../places/place-read.ts";
import { readByGoogleIds } from "../places/google-ids.ts";

/**
 * The Name pipeline for a caller that is not a search bar — the Chat Agent
 * (MESITA-2339). Google's name is canonical (MESITA-2896): ONE Text Search
 * for the named place near the anchor, kept only where Mesita holds its
 * google_place_id and the row is listed and clears Discovery › General, in
 * Google's order. A place Text Search does not return is not found.
 */
export async function nameGooglePlaces(
  admin: SupabaseClient,
  map: MapConfig,
  general: GeneralConfig,
  text: string,
  origin: { lat: number; lng: number } | null,
  cap: number,
): Promise<ListedRow[]> {
  const query = text.trim();
  if (!query || cap <= 0) return [];
  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return [];
  // A Google failure reads as "not found" here: the Chat Agent answers
  // from Mesita, never with an error card.
  const { items: hits } = await fetchTextSearch(query, keyRes.key, map, origin, cap);
  const order = [...new Set(hits.map((h) => h.placeId).filter(Boolean))];
  if (order.length === 0) return [];
  const { data, error } = await readByGoogleIds<ListedRow>(admin, order, (column, values) => {
    const base = readPlaces(admin, `${LISTED_COLUMNS}, description`)
      .in(column, values)
      .eq("state", "active");
    return applyGeneralGateQuery(base as unknown as GeneralGateQuery, general) as unknown as typeof base;
  });
  if (error) {
    console.error("[name-pipeline] name google:", error.message);
    return [];
  }
  const rank = new Map(order.map((id, i) => [id, i]));
  return (data ?? [])
    .filter((row) => row.google_place_id && rank.has(row.google_place_id))
    .sort((a, b) => rank.get(a.google_place_id!)! - rank.get(b.google_place_id!)!)
    .slice(0, cap);
}

/** An area the guest names, as a point to search around. */
export type ChatArea = { name: string; address: string; lat: number; lng: number };

/** The point behind "Distrito Tec" or "Barrio Antiguo": ONE Google Text
 *  Search near the guest, an area before an establishment of that name. Null
 *  when Google has none or cannot be asked. */
export async function chatAreaPoint(
  map: MapConfig,
  text: string,
  origin: { lat: number; lng: number } | null,
): Promise<ChatArea | null> {
  const query = text.trim();
  if (!query) return null;
  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return null;
  const { items } = await fetchTextSearch(query, keyRes.key, map, origin, 5, true);
  const hit = items.find((i) => i.kind === "location" && i.lat != null && i.lng != null) ??
    items.find((i) => i.lat != null && i.lng != null);
  return hit ? { name: hit.mainText, address: hit.secondaryText, lat: hit.lat!, lng: hit.lng! } : null;
}
