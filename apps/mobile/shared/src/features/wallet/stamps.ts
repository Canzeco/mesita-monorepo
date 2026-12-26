import { z } from "zod";

import { callEdge, EdgeError, oneOf } from "@/lib/edge";

// THE STAMPS ON A LOYALTY CARD (MESITA-7772): the guest's Rewards card at this
// place, read through the door rewards.mesita.ai uses, asked for the count
// alone (`stamps_only`: no QR, no picture). This schema keeps no code and no
// address either way, so the phone never holds the reward QR: for a stamp the
// place scans the guest's visits card on rewards.mesita.ai, and paying here
// never stamps one (docs/rewards/README.md).

const schema = z.object({
  state: oneOf("preview", "active", "full", "left", "left_full", "place_off", "paused"),
  card: z.object({ reward_line: z.string().nullish().catch(null) }).nullish().catch(null),
  member: z
    .object({ visits: z.number().catch(0), visits_to_fill: z.number().catch(0), full: z.boolean().catch(false) })
    .nullish()
    .catch(null),
});

/** `paused`: the place's card or Rewards is off here, and the count is kept. */
export type Stamps = { filled: number; total: number; full: boolean; paused: boolean; reward: string | null };

/** No card of the guest's to show: not a member, or one who left a card that was not full. */
const NOT_HELD = ["preview", "left"];

/** Null: no stamps to show here. The place has no card, Rewards is off, or
 *  the guest holds none. Anything else that fails throws. */
async function readStamps(placeId: string, signal?: AbortSignal): Promise<Stamps | null> {
  try {
    const read = await callEdge("consumer-reward-card-get", { place_id: placeId, stamps_only: true }, schema, { signal });
    const m = read.member;
    if (!m || m.visits_to_fill < 1 || NOT_HELD.includes(read.state)) return null;
    return {
      filled: Math.max(0, Math.min(m.visits, m.visits_to_fill)),
      total: m.visits_to_fill,
      full: m.full,
      paused: read.state === "place_off" || read.state === "paused",
      reward: read.card?.reward_line?.trim() || null,
    };
  } catch (err) {
    if (err instanceof EdgeError && (err.code === "no_card" || err.code === "not_available")) return null;
    throw err;
  }
}

/** Mesita has not set the key that signs a card's code (an older server asks
 *  it even for the count): asking again does not help. */
export const stampsNotReady = (err: unknown): boolean => err instanceof EdgeError && err.code === "not_ready";

export function stampsQuery(placeId: string) {
  return {
    queryKey: ["stamps", placeId] as const,
    queryFn: ({ signal }: { signal?: AbortSignal }) => readStamps(placeId, signal),
    enabled: placeId !== "",
    retry: (count: number, err: unknown) => count < 2 && !stampsNotReady(err) && (!(err instanceof EdgeError) || err.retry === "safe"),
  };
}

/** The guest's own visits card, with the address the staff scans to count a
 *  visit or give the reward: read when its page opens and never kept
 *  (Mesita Mini, MESITA-8063). `url` is null in a state with no QR. */
type VisitsCard = Stamps & { url: string | null };

const cardSchema = schema.extend({
  member: z
    .object({ visits: z.number(), visits_to_fill: z.number(), full: z.boolean().catch(false), url: z.string().nullish().catch(null) })
    .nullish()
    .catch(null),
});

export function visitsCardQuery(placeId: string) {
  return {
    queryKey: ["visits-card", placeId] as const,
    queryFn: async ({ signal }: { signal?: AbortSignal }): Promise<VisitsCard | null> => {
      const read = await callEdge("consumer-reward-card-get", { place_id: placeId }, cardSchema, { signal });
      const m = read.member;
      if (!m || m.visits_to_fill < 1 || NOT_HELD.includes(read.state)) return null;
      return {
        filled: Math.max(0, Math.min(m.visits, m.visits_to_fill)),
        total: m.visits_to_fill,
        full: m.full,
        paused: read.state === "place_off" || read.state === "paused",
        reward: read.card?.reward_line?.trim() || null,
        url: m.url ?? null,
      };
    },
    enabled: placeId !== "",
    gcTime: 0,
  };
}
