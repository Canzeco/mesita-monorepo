import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";

import { openBillQuery } from "./api";
import { needsGuest } from "./visit";

/** How often a screen in front reads the open bill again. */
export const OPEN_BILL_READ_MS = 10_000;

/** The place of the bill that waits for the guest, or null: Mesita Mini's
 *  Wallet says it on that card (MESITA-8063). */
export function useOpenBillPlace(enabled: boolean): string | null {
  const focused = useIsFocused();
  const read = useQuery({ ...openBillQuery, enabled, refetchInterval: focused ? OPEN_BILL_READ_MS : false });
  const bill = read.data?.bill ?? null;
  return needsGuest(bill) ? (bill.place.id ?? null) : null;
}
