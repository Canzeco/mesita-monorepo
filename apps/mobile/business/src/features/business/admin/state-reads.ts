import { useQuery } from "@tanstack/react-query";

import { useSession } from "@/features/auth";

import { getTeam, type TeamMember } from "../general/api";
import { getPayments, type PlacePayments } from "../payments/api";
import { listVerifications } from "./api";

// The three reads behind the business's states (web use-place-state-reads.ts,
// MESITA-3588): who owns the place, the claims that wait, and its payments.
// Admin › States' List and its Lifecycle read the same ones, so the two never
// disagree. The query keys are Team's, Verification's and Commerce's, so one
// read serves every page.

/** `undefined` = still reading, `null` = the read failed (shown "?", never a false no). */
export type Read<T> = T | null | undefined;

export type PlaceStateReads = {
  /** The live owner, `false` for none. */
  owner: Read<TeamMember | false>;
  /** Claim requests Mesita has not decided yet. */
  claims: Read<number>;
  payments: Read<PlacePayments>;
};

const readOf = <T, R>(q: { isPending: boolean; isError: boolean; data: T | undefined }, pick: (v: T) => R): Read<R> =>
  q.isPending ? undefined : q.isError || q.data === undefined ? null : pick(q.data);

export function usePlaceStateReads(placeId: string, lng: string): PlaceStateReads {
  const { guestId } = useSession();
  const team = useQuery({ queryKey: ["business", "team", guestId, placeId], queryFn: ({ signal }) => getTeam(placeId, signal) });
  const claims = useQuery({ queryKey: ["business", "verifications", guestId, placeId], queryFn: ({ signal }) => listVerifications(placeId, signal) });
  const payments = useQuery({ queryKey: ["business", "payments", guestId, placeId, lng], queryFn: ({ signal }) => getPayments(placeId, lng, signal) });
  return {
    owner: readOf(team, (t) => t.members.find((m) => m.role === "owner" && m.live) ?? false),
    claims: readOf(claims, (c) => c.length),
    payments: readOf(payments, (p) => p),
  };
}
