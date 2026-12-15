import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";

import { callEdge } from "@/lib/edge";

import { resolveLocation } from "./api";
import { type Point } from "./model";

/** SAVED ADDRESSES (MESITA-6914): the signed-in guest's Home · Work · Hotel ·
 *  Other, kept on the server (consumer-saved-addresses-list and
 *  consumer-saved-address-save) so they follow the guest to every phone. A
 *  saved address is a point: picked, it ranks like Current location. */
export const ADDRESS_KINDS = ["home", "work", "hotel", "other"] as const;
export type AddressKind = (typeof ADDRESS_KINDS)[number];
export type SavedAddress = Point & { id: string; kind: AddressKind; line: string };

/** At most this many (the server's SAVED_ADDRESSES_MAX). */
export const SAVED_ADDRESSES_MAX = 8;

const addressSchema = z.object({
  id: z.string(),
  kind: z.enum(ADDRESS_KINDS),
  line: z.string(),
  lat: z.number(),
  lng: z.number(),
});
const listSchema = z.object({ addresses: z.array(addressSchema).catch([]) });

export const savedAddressKeys = {
  list: ["saved-addresses"] as const,
  search: (term: string) => ["saved-addresses", "search", term] as const,
};

export async function listSavedAddresses(signal?: AbortSignal): Promise<SavedAddress[]> {
  return (await callEdge("consumer-saved-addresses-list", {}, listSchema, { signal })).addresses;
}

export type AddressWrite =
  | { op: "add"; kind: AddressKind; line: string; lat: number; lng: number }
  | { op: "rename"; id: string; kind: AddressKind }
  | { op: "remove"; id: string };

/** One write; the answer is the guest's whole list after it. A ninth add is
 *  an EdgeError with code `full`. */
export async function writeSavedAddress(write: AddressWrite): Promise<SavedAddress[]> {
  return (await callEdge("consumer-saved-address-save", write, listSchema, { mutation: true })).addresses;
}

export function useSavedAddresses(member: boolean) {
  return useQuery({
    queryKey: savedAddressKeys.list,
    queryFn: ({ signal }) => listSavedAddresses(signal),
    enabled: member,
  });
}

/** Add, rename or remove: the list on screen is the server's answer. */
export function useWriteSavedAddress() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: writeSavedAddress,
    onSuccess: (list) => client.setQueryData(savedAddressKeys.list, list),
  });
}

export type AddressHit = { placeId: string; mainText: string; secondaryText: string };

/** Save an address's search waits this long after the last keystroke. */
const IDLE_MS = 300;

/** Street addresses only (consumer-places-suggest's `address` mode): one
 *  Google call per rested term of 3 or more, inside the screen's billing
 *  session, ranked around `origin`. A term asked once is not asked again. */
export function useAddressSearch(input: string, sessionToken: string, origin: Point) {
  const term = input.trim();
  const [settled, setSettled] = useState(term);
  useEffect(() => {
    const id = setTimeout(() => setSettled(term), IDLE_MS);
    return () => clearTimeout(id);
  }, [term]);
  const query = useQuery({
    queryKey: savedAddressKeys.search(settled),
    // `origin` only biases the ranking: a new point never re-runs a search.
    queryFn: async ({ signal }) =>
      (
        await callEdge(
          "consumer-places-suggest",
          { mode: "address", input: settled, sessionToken, lat: origin.lat, lng: origin.lng },
          z.object({
            addresses: z
              .array(z.object({ placeId: z.string(), mainText: z.string(), secondaryText: z.string().catch("") }))
              .catch([]),
          }),
          { signal },
        )
      ).addresses,
    enabled: settled.length >= 3 && term.length >= 3,
    staleTime: "static",
    placeholderData: keepPreviousData,
  });
  return { ...query, waiting: term.length >= 3 && term !== settled };
}

/** The picked address's point: one Details call that closes the search's
 *  billing session. */
export function useResolveAddress(sessionToken: string) {
  return useMutation({ mutationFn: (placeId: string) => resolveLocation(placeId, sessionToken) });
}
