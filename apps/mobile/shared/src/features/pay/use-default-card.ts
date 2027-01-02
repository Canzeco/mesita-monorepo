import { useQuery } from "@tanstack/react-query";

import { defaultCardId, LAST_CARD_KEY, readLastCard } from "./last-card";
import type { MethodCard } from "./method";
import { useSavedCards } from "./use-saved-cards";

/** The guest's default saved card, the one Buy Credits inside Pay Bill charges
 *  (MESITA-8096). Null while it loads and with none saved. */
export function useDefaultCard(enabled: boolean): MethodCard | null {
  const cards = useSavedCards(enabled).data?.cards;
  const last = useQuery({ queryKey: LAST_CARD_KEY, queryFn: readLastCard, staleTime: Infinity, enabled });
  if (!cards || last.isPending) return null;
  const id = defaultCardId(cards, last.data ?? null);
  return cards.find((c) => c.id === id) ?? null;
}
