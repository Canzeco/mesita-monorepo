import { z } from "zod";

import { callEdge, EdgeError, oneOf } from "@/lib/edge";

// THE STAMPS ON A LOYALTY CARD (MESITA-7772): the guest's Rewards card at this
// place, read through the door rewards.mesita.ai uses, asked for the count
// alone (`stamps_only`: no QR, no picture). Only the visits card's own page
// (`visitsCardQuery`, Mesita Mini) reads the address the staff scans, while it
// is open; it is never kept, stored or logged (docs/rewards/README.md).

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

function stampsOf(read: z.infer<typeof schema>): Stamps | null {
  const m = read.member;
  if (!m || m.visits_to_fill < 1 || NOT_HELD.includes(read.state)) return null;
  return {
    filled: Math.max(0, Math.min(m.visits, m.visits_to_fill)),
    total: m.visits_to_fill,
    full: m.full,
    paused: read.state === "place_off" || read.state === "paused",
    reward: read.card?.reward_line?.trim() || null,
  };
}

/** The server's lasting "no card here" is an answer, not a failure: null.
 *  Anything else that fails throws. */
function noCard(err: unknown): null {
  if (err instanceof EdgeError && (err.code === "no_card" || err.code === "not_available")) return null;
  throw err;
}

/** Null: no stamps to show here. The place has no card, Rewards is off, or
 *  the guest holds none. */
const readStamps = (placeId: string, signal?: AbortSignal): Promise<Stamps | null> =>
  callEdge("consumer-reward-card-get", { place_id: placeId, stamps_only: true }, schema, { signal }).then(stampsOf).catch(noCard);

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
type VisitsCard = Stamps & { url: string | null; name: string | null; photo: string | null };

const words = z.string().nullish().catch(null);
const cardSchema = schema.extend({
  // A photo or a name that is missing never takes the QR away.
  place: z.object({ name: words, photo: words }).nullish().catch(null),
  member: z
    .object({ visits: z.number(), visits_to_fill: z.number(), full: z.boolean().catch(false), url: z.string().nullish().catch(null) })
    .nullish()
    .catch(null),
});

export function visitsCardQuery(placeId: string) {
  return {
    queryKey: ["visits-card", placeId] as const,
    queryFn: ({ signal }: { signal?: AbortSignal }): Promise<VisitsCard | null> =>
      callEdge("consumer-reward-card-get", { place_id: placeId }, cardSchema, { signal })
        .then((read) => {
          const stamps = stampsOf(read);
          return stamps && { ...stamps, url: read.member?.url ?? null, name: read.place?.name?.trim() || null, photo: read.place?.photo ?? null };
        })
        .catch(noCard),
    enabled: placeId !== "",
    gcTime: 0,
  };
}
