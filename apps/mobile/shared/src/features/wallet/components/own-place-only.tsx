import { useQuery } from "@tanstack/react-query";
import { Redirect } from "expo-router";
import type { ReactNode } from "react";

import { PageLoading } from "@/components/page-loading";

import { myPlacesQuery } from "../my-places";

/** ONLY THE GUEST'S OWN PLACES (Mesita Wallet, MESITA-8079): Buy Credits,
 *  Reserve and Pay Bill at a place that is not one of theirs go back to the
 *  Wallet, where scanning its QR adds it. A convenience, not a lock: the
 *  server's doors answer for any place, and decide by their own rules. So a
 *  list that could not be read lets the page through, to say what failed
 *  itself. `placeId` empty: no place was asked for, and nothing is checked. */
export function OwnPlaceOnly({ placeId, children }: { placeId: string; children: ReactNode }) {
  const read = useQuery({ ...myPlacesQuery, enabled: placeId !== "" });
  if (placeId === "" || read.isError || read.fetchStatus === "paused") return children;
  if (!read.data) return <PageLoading />;
  return read.data.some((place) => place.place_id === placeId) ? children : <Redirect href="/" />;
}

/** Whether a place's doors above open for this guest, so a page draws no button
 *  that would only bring them back to the Wallet: a table that is over may be
 *  all that tied them to a place. A list not read yet, or unreadable, says yes. */
export function useOpensPlace(): (placeId: string) => boolean {
  const { data } = useQuery(myPlacesQuery);
  return (placeId) => !data || data.some((place) => place.place_id === placeId);
}
