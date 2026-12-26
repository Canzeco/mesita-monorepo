import { useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";
import { useCallback, useEffect, useMemo } from "react";

import { useGate } from "@/features/auth";
import { specialRows } from "@/generated/shared/lib/offers";
import type { SpecialOfferRow } from "@/generated/shared/place-detail";
import { LIVE, useLiveEvent } from "@/lib/realtime";

import { previewGooglePlace } from "./preview";
import { getPlaceDetail, getPlaceMoney, isMesitaPlaceId, recordView } from "./api";
import type { MoneyRead } from "./money-merge";
import { getPlaceCreatePricing, type PlaceCreatePricing } from "./place-create";

/** The phone's last fix, only when the guest already allowed location: a
 *  view never asks for it. Null without one. */
async function knownFix(): Promise<{ lat: number; lng: number } | null> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const last = await Location.getLastKnownPositionAsync();
    return last ? { lat: last.coords.latitude, lng: last.coords.longitude } : null;
  } catch {
    return null;
  }
}

/** The place read's cache key: every screen that reads a place shares it. */
export const placeDetailKey = (id: string) => ["place-detail", id] as const;

/** The place read, as useQuery takes it. A screen adds its own `enabled`. */
export const placeDetailQuery = (id: string) => ({
  queryKey: placeDetailKey(id),
  queryFn: ({ signal }: { signal: AbortSignal }) => getPlaceDetail(id, signal),
});

/** Counts this open of the place, once per mount, and again as a member after sign-in (MESITA-5525). It waits for
 *  the gate to settle so a member's view is never sent as a visitor's. A
 *  failure is silent: a lost view never breaks the screen. A Rebuild the
 *  view starts is never shown to guests (MESITA-6926). */
export function useRecordView(placeId: string): void {
  const { gate, member } = useGate();
  const settled = gate !== "starting";
  useEffect(() => {
    if (!settled || !placeId) return;
    void knownFix()
      .then((at) => recordView(placeId, at))
      .catch(() => undefined);
  }, [placeId, settled, member]);
}

/** The place's offer and the guest's credit here, read on open and again when
 *  the server says the guest's balance here changed (MESITA-5803). The read's
 *  state, for mergeMoney (MESITA-6357): a failed read keeps what the place
 *  read said. */
export function usePlaceMoney(placeId: string): MoneyRead {
  const query = useQuery({
    queryKey: ["place-money", placeId],
    enabled: isMesitaPlaceId(placeId),
    // A query never answers undefined: no offer is null.
    queryFn: ({ signal }) => getPlaceMoney(placeId, signal).then((money) => money ?? null),
  });
  const { refetch } = query;
  useLiveEvent(LIVE.balance, (event) => {
    if (event.resync || event.id === placeId.toLowerCase()) void refetch();
  });
  const enabled = isMesitaPlaceId(placeId);
  return { enabled, pending: enabled && query.isPending, data: query.data };
}

/** THE PLACE'S SPECIAL VOUCHERS, FRESH (MESITA-7727): the rows the money
 *  read lists on sale now (the generated specialRows), from the same read
 *  and the same cache entry as usePlaceMoney. Empty while the read is out,
 *  when it failed, and whenever the server sends no Special block: then
 *  nothing Special is drawn. `failed`: the read failed with nothing
 *  kept, so "no row" says nothing about what is on sale. `reread` lists again
 *  (after a refused buy, or when a screen regains focus). `on` false asks nothing. */
export function usePlaceSpecial(placeId: string, on = true): { rows: SpecialOfferRow[]; pending: boolean; failed: boolean; reread: () => void } {
  const enabled = on && isMesitaPlaceId(placeId);
  const query = useQuery({
    queryKey: ["place-money", placeId],
    enabled,
    queryFn: ({ signal }) => getPlaceMoney(placeId, signal).then((money) => money ?? null),
  });
  const { refetch } = query;
  const reread = useCallback(() => {
    if (enabled) void refetch();
  }, [enabled, refetch]);
  useLiveEvent(LIVE.balance, (event) => {
    if (enabled && (event.resync || event.id === placeId.toLowerCase())) void refetch();
  });
  const rows = useMemo(() => (enabled ? specialRows(query.data) : []), [enabled, query.data]);
  return { rows, pending: enabled && query.isPending, failed: enabled && query.isError && query.data === undefined, reread };
}

/** Google's facts for a place not on Mesita yet, read once per place: the
 *  guest's previews of a day are counted (by the server,
 *  _shared/places/create-quota.ts). */
export function useAddPreview(gid: string) {
  return useQuery({
    queryKey: ["place-preview", gid],
    queryFn: ({ signal }) => previewGooglePlace(gid, signal),
    enabled: gid !== "",
    staleTime: 60 * 60_000,
    retry: false,
  });
}

/** What adding a new place costs now (MESITA-5180), or null while it is
 *  unknown (loading, or a failed read: a member's free Add, and a 402 from
 *  the create turns the add paid). */
export function useAddPricing(): PlaceCreatePricing | null {
  // MESITA-6405: one price in every country, so one read serves every place.
  const pricing = useQuery({
    queryKey: ["place-create-pricing"],
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => getPlaceCreatePricing(signal),
  });
  return pricing.data ?? null;
}
