import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";

import { useCapabilities } from "@/features/auth";
import { useActiveLocation } from "@/features/discovery";
import { features } from "@/lib/app-features";
import i18n from "@/lib/i18n/config";

import { readPayMethod } from "./api";
import { BIDS_KEY, liveBid, readBids, secondsLeftAt, takesBidNow, wholePct, type Bid } from "./bids";

/** How often a live bid is read again while the screen is in front: a place
 *  that accepts shows within this. */
const LIVE_READ_MS = 5_000;

/** The one query of the bid screens: the rules, the places and the bids. */
export function useBids(enabled = true) {
  const location = useActiveLocation();
  const at = location.location ? { lat: location.location.lat, lng: location.location.lng } : null;
  const focused = useIsFocused();
  const query = useQuery({
    queryKey: [...BIDS_KEY, at ? Math.round(at.lat * 1000) : null, at ? Math.round(at.lng * 1000) : null],
    queryFn: ({ signal }) => readBids(at, signal),
    enabled: enabled && features.bids,
    // A location that lands late keeps the last answer on screen while the
    // new one is read, so Bid Credits never drops out (MESITA-7643).
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (focused && q.state.data && liveBid(q.state.data.bids) ? LIVE_READ_MS : false),
  });
  return { query, at };
}

/** Starts the bids read when the app opens (MESITA-7643), so Pay already
 *  has it for a live bid's row. With Payments off
 *  there is no Pay to warm (MESITA-7700); a bid's own ticket still reads. */
export function useWarmBids(): void {
  useBids(useCapabilities().payments);
}

/** The guest's saved cards, read again when the screen comes back to the
 *  front: a card just added on Add card is there. */
export function useSavedCards(enabled = true) {
  const focused = useIsFocused();
  return useQuery({ queryKey: ["pay-method"], queryFn: ({ signal }) => readPayMethod(signal), enabled: enabled && focused, staleTime: 0 });
}

/** A clock that ticks every `ms` (a second) while `on`. */
export function useNow(on: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [on, ms]);
  return now;
}

/** Whether this place takes a bid now (`takesBidNow`, MESITA-7775), the one
 *  answer every Bid door reads: the card's Buy Credits, the place screen's Bid
 *  Bonus and the Bid card on the place's Buy Credits page. False while the
 *  `bids` flag is off or they are not read yet. Asked only with Payments on. */
export function useTakesBids(placeId: string): boolean {
  const on = useCapabilities().payments && !!placeId;
  const { query } = useBids(on);
  return on && query.data ? takesBidNow(placeId, query.data.places) : false;
}

/** A live bid in one line of a ticket row: its fixed bonus and the whole
 *  minutes it has left, counted from the read (MESITA-7662). */
export function bidLeftLine(b: Pick<Bid, "status" | "bonus_bps" | "seconds_left">, readAt: number, now = Date.now()): string {
  const minutes = Math.ceil(secondsLeftAt(b, readAt, Math.max(now, readAt)) / 60);
  return `${i18n.t("bids.row.bonus", { pct: wholePct(b.bonus_bps) })} · ${i18n.t("bids.row.left", { count: minutes })}`;
}
