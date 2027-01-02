import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";

import { readPayMethod } from "./api";

/** The guest's saved cards, read again when the screen comes back to the
 *  front: a card just added on Add card is there. */
export function useSavedCards(enabled = true) {
  const focused = useIsFocused();
  return useQuery({ queryKey: ["pay-method"], queryFn: ({ signal }) => readPayMethod(signal), enabled: enabled && focused, staleTime: 0 });
}
