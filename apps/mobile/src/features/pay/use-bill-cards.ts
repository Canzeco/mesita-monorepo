import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { defaultCardId, LAST_CARD_KEY, readLastCard } from "./last-card";
import type { CardsRead } from "./pay-choice";
import { useSavedCards } from "./use-bids";

/** Cards still loading after this long count as not loaded: the table is
 *  there at once, and the card can be tried again. */
export const CARDS_LATE_MS = 3_000;

/** THE SAVED CARDS ON PAY BILL (MESITA-6785): the one list Pay, a bid and
 *  Method read, with this phone's default. `waiting`: the guest is choosing,
 *  so a slow read is given up after CARDS_LATE_MS. */
export function useBillCards(enabled: boolean, waiting: boolean): { read: CardsRead; refetch: () => void } {
  const query = useSavedCards(enabled);
  const last = useQuery({ queryKey: LAST_CARD_KEY, queryFn: readLastCard, staleTime: Infinity, enabled });
  const loading = enabled && waiting && (query.isPending || last.isPending);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const id = setTimeout(() => setLate(true), CARDS_LATE_MS);
    return () => {
      clearTimeout(id);
      setLate(false);
    };
  }, [loading]);
  const { refetch: again } = query;
  const refetch = useCallback(() => void again(), [again]);
  const read = useMemo((): CardsRead => {
    if (query.data && !last.isPending) return { state: "read", cards: query.data.cards, defaultId: defaultCardId(query.data.cards, last.data ?? null) };
    return query.isError || late ? { state: "failed" } : { state: "loading" };
  }, [query.data, query.isError, last.data, last.isPending, late]);
  return useMemo(() => ({ read, refetch }), [read, refetch]);
}
