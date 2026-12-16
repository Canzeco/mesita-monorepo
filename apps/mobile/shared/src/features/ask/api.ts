import { z } from "zod";

import { cancelReservation, createReservation, updateReservation } from "@/features/reservations";
import { callEdge } from "@/lib/edge";

// MEMO, THE CHAT (MESITA-7163, docs/chat-agent): one question, one answer. The server
// keeps nothing between turns, so the app sends the thread and the places
// already named. It only PROPOSES a table: the guest's tap on the card calls
// the reservation's own function, here.

const place = z.object({
  id: z.string(),
  name: z.string(),
  address: z.string().nullish().catch(null),
  photo: z.string().nullish().catch(null),
  // The card's facts (MESITA-7184).
  kind: z.string().nullish().catch(null),
  hours: z.unknown(),
  timezone: z.string().nullish().catch(null),
  takes_reservations: z.boolean().nullish().catch(null),
});
export type AskPlace = z.infer<typeof place>;

const table = {
  place_id: z.string(),
  place_name: z.string(),
  timezone: z.string(),
  reserved_at: z.string(),
  party_size: z.number(),
};
const proposal = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("book"), ...table, first_name: z.string(), last_name: z.string(), notes: z.string().nullable() }),
  z.object({ kind: z.literal("change"), reservation_id: z.string(), ...table }),
  z.object({ kind: z.literal("cancel"), reservation_id: z.string(), ...table }),
]);
export type AskProposal = z.infer<typeof proposal>;

export type AskTurn = { role: "user" | "assistant"; content: string };
export type AskAnswer = { answer: string; places: AskPlace[]; proposal: AskProposal | null };

/** The turns the model rereads: the whole evening, not the whole year. */
const HISTORY_MAX = 24;

export function ask(
  input: { query: string; history: readonly AskTurn[]; at: { lat: number; lng: number } | null; seen: readonly string[] },
  signal?: AbortSignal,
): Promise<AskAnswer> {
  return callEdge(
    "consumer-memo-ask",
    {
      query: input.query,
      history: input.history.slice(-HISTORY_MAX),
      ...(input.at ? { latitude: input.at.lat, longitude: input.at.lng } : {}),
      seen: input.seen,
    },
    z.object({ answer: z.string(), places: z.array(place).catch([]), proposal: proposal.nullish().catch(null).transform((v) => v ?? null) }),
    // Takes a slot of the day, writes nothing; it may look several things up.
    { signal, slow: true },
  );
}

/** What the guest's tap sends; the reservation's id. A book's `requestId` is
 *  the card's own, so a second tap after a lost answer never makes two. */
export async function sendProposal(p: AskProposal, requestId: string): Promise<string> {
  if (p.kind === "cancel") {
    await cancelReservation(p.reservation_id);
    return p.reservation_id;
  }
  if (p.kind === "change") {
    await updateReservation(p.reservation_id, { reservedAt: p.reserved_at, partySize: p.party_size });
    return p.reservation_id;
  }
  return createReservation({
    placeId: p.place_id,
    reservedAt: p.reserved_at,
    partySize: p.party_size,
    notes: p.notes ?? "",
    firstName: p.first_name,
    lastName: p.last_name,
    requestId,
    // The card says one time: no window the guest did not see.
    windowMinutes: 0,
  });
}
