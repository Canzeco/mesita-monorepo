import { z } from "zod";

import { cardColorOf } from "@/generated/shared/lib/card-colors";
import { callEdge, EdgeError } from "@/lib/edge";

import { WALLET_KEY, type LoyaltyCard } from "./api";

// THE GUEST'S OWN PLACES (MESITA-8063, docs/functions/my-places.md): the ones
// they added or hold something at, last used first, and which actions are on
// at each. Mesita Wallet shows these and never another place. Every amount and
// every yes or no is the server's.

const myPlaceSchema = z.object({
  place_id: z.string(),
  name: z.string().nullish().transform((v) => v ?? null),
  photo_url: z.string().nullish().transform((v) => v ?? null),
  /** The card's colour; pink from an older server (MESITA-8097). */
  card_color: z.unknown().optional().transform(cardColorOf),
  currency: z.string(),
  // Money: a row without its amounts fails the read instead of showing 0.
  credits_cents: z.number(),
  spendable_cents: z.number(),
  pending_cents: z.number(),
  refund_cents: z.number(),
  visits: z.number().nullish().catch(null),
  visits_goal: z.number().nullish().catch(null),
  reward_line: z.string().nullish().catch(null),
  card_owed: z.boolean().catch(false),
  pay_bill: z.boolean().catch(false),
  buy: z.boolean().catch(false),
  gift: z.boolean().catch(false),
  reserve: z.boolean().catch(false),
});
export type MyPlace = z.infer<typeof myPlaceSchema>;

/** Under WALLET_KEY: whatever reads the wallet again (a purchase, a gift, the
 *  live balance) reads these again with it. */
export const MY_PLACES_KEY = [...WALLET_KEY, "mine"] as const;

export const myPlacesQuery = {
  queryKey: MY_PLACES_KEY,
  queryFn: ({ signal }: { signal?: AbortSignal }) => callEdge("consumer-my-places-list", {}, z.object({ places: z.array(myPlaceSchema) }), { signal }).then((r) => r.places),
};

const addSchema = z.object({
  outcome: z.enum(["added", "already"]).catch("added"),
  place: z.object({ place_id: z.string(), name: z.string().nullish().catch(null) }),
});

/** Asking again is safe: the server adds a place once. */
export function addMyPlace(placeId: string, source: "scan" | "link"): Promise<z.infer<typeof addSchema>> {
  return callEdge("consumer-my-place-add", { place_id: placeId, source }, addSchema, { mutation: true });
}

/** Why a place could not be added: the catalog key of its line, and whether
 *  trying again can help. `profile`: the guest's name or birth year is missing. */
export function addRefusal(err: unknown): { key: string; retry: boolean; profile: boolean } {
  const code = err instanceof EdgeError ? err.code : "";
  if (err instanceof EdgeError && err.kind === "network") return { key: "app.error.noConnection", retry: true, profile: false };
  if (code === "place_not_found" || code === "bad_request") return { key: "pay.wallet.notAPlace", retry: false, profile: false };
  if (code === "place_has_no_card" || code === "commerce_account_terminated") return { key: "pay.wallet.noCard", retry: false, profile: false };
  if (code === "profile_needed") return { key: "pay.wallet.profileNeeded", retry: true, profile: true };
  return { key: "pay.wallet.addFailed", retry: true, profile: false };
}

/** What a card says under its amount, one line, the most pressing first: a
 *  bill to pay, a reward ready, a purchase being confirmed, a refund on its
 *  way, credits on the way. The refund comes before the bonus: the card says a
 *  bonus still to land in its own pill, so a refund behind it would never be
 *  said (MESITA-8079). Catalog keys; the amount is the server's. */
type CardNote = {
  key: string;
  /** Fewer words, for a row. */
  short?: string;
  icon: "receipt" | "gift" | "clock";
  cents: number | null;
};
export function cardNote(place: Pick<MyPlace, "card_owed" | "pending_cents" | "refund_cents">, at: { bill: boolean; confirming: boolean }): CardNote | null {
  if (at.bill) return { key: "pay.wallet.note.bill", icon: "receipt", cents: null };
  if (place.card_owed) return { key: "pay.wallet.note.reward", icon: "gift", cents: null };
  if (at.confirming) return { key: "pay.wallet.note.confirming", icon: "clock", cents: null };
  if (place.refund_cents > 0) return { key: "pay.wallet.note.refund", short: "pay.wallet.note.refundShort", icon: "clock", cents: place.refund_cents };
  if (place.pending_cents > 0) return { key: "pay.card.pendingPlus", icon: "clock", cents: place.pending_cents };
  return null;
}

/** What a card's row says at its right: its credits, with the note's icon
 *  beside them; with no credits the note's own words; else nothing. */
export function rowSlot(creditsCents: number, note: CardNote | null): { cents: number | null; note: CardNote | null } | null {
  if (creditsCents > 0) return { cents: creditsCents, note };
  return note && { cents: null, note };
}

/** A place with a visits card and no credits yet has no row in the wallet
 *  read; its card is drawn from its own row, holding nothing. */
export function cardOfMine(place: MyPlace, name: string): LoyaltyCard {
  return {
    placeId: place.place_id,
    name,
    photo: place.photo_url,
    color: place.card_color,
    currency: place.currency,
    balanceCents: place.credits_cents,
    availableCents: place.credits_cents - place.pending_cents,
    pendingCents: place.pending_cents,
    spendableCents: place.spendable_cents,
    sells: place.buy,
    gone: false,
    pinned: true,
    lockedCents: place.refund_cents,
    refundIds: [],
    notRecovered: false,
    entries: [],
  };
}
