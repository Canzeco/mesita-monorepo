import { useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";
import { useEffect, useState } from "react";

import { useGate } from "@/features/auth";
import { LIVE, useLiveEvent } from "@/lib/realtime";
import { anonymousSessionId } from "@/lib/sign-gate";

import { getPlaceMoney, isMesitaPlaceId, recordView } from "./api";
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

/** Counts this open of the place, once per mount, and again as a member after sign-in (MESITA-5525). It waits for
 *  the gate to settle so a member's view is never sent as a visitor's. A
 *  failure is silent: a lost view never breaks the screen. True when the
 *  view's answer found the place mid-Enrich (MESITA-2952): the screen wears
 *  Enriching until the place is Enriched. */
export function useRecordView(placeId: string): boolean {
  const { gate, member } = useGate();
  const settled = gate !== "starting";
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  useEffect(() => {
    if (!settled || !placeId) return;
    let cancelled = false;
    void knownFix()
      .then((at) => recordView(placeId, member ? null : anonymousSessionId(), at))
      .then((answer) => {
        if (!cancelled && answer.enriching) setEnrichingId(placeId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [placeId, settled, member]);
  return enrichingId === placeId;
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

/** What adding a new place costs now (MESITA-5180), or null while it is
 *  unknown (a guest, loading, or a failed read: today's free Add, and a 402
 *  from the create turns the add paid). */
export function useAddPricing(googlePlaceId?: string | null): PlaceCreatePricing | null {
  const member = useGate().member;
  // MESITA-6354: the price is per country; a place's own read names it.
  const pricing = useQuery({
    queryKey: ["place-create-pricing", googlePlaceId ?? null],
    enabled: member,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => getPlaceCreatePricing(signal, googlePlaceId),
  });
  return member ? (pricing.data ?? null) : null;
}
