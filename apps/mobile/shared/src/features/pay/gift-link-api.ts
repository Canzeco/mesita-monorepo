import { z } from "zod";
import { catalogMap } from "@/lib/i18n/catalog-map";
import { callEdge } from "@/lib/edge";

// ── A friend's gift link (MESITA-5387, the deleted web guest app's GiftClaimSheet) ────────────
// /wallet/gift/<token> and its short /g/<token> open this native screen
// instead of bouncing to the in-app browser. Both reading and taking a link
// are the one Edge Function, consumer-gift-claim: `look: true` only
// reads it, its absence takes it.

export type GiftLink = {
  /** "unknown": a status this build does not know. It offers no Take. */
  status: "open" | "claimed" | "taken_back" | "unknown";
  amountCents: number;
  currency: string;
  /** The caller sent it. */
  mine: boolean;
  /** The caller already took it. */
  yours: boolean;
  placeId: string | null;
  placeName: string | null;
};

const giftLinkSchema = z.object({
  status: z.enum(["open", "claimed", "taken_back", "unknown"]).catch("unknown"),
  amount_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  mine: z.boolean().catch(false),
  yours: z.boolean().catch(false),
  place: z.object({ id: z.string().catch(""), name: z.string().nullish().catch(null) }).nullish().catch(null),
});

function readGiftLink(row: z.infer<typeof giftLinkSchema>): GiftLink {
  return {
    status: row.status,
    amountCents: row.amount_cents,
    currency: row.currency,
    mine: row.mine,
    yours: row.yours,
    placeId: row.place?.id || null,
    placeName: row.place?.name ?? null,
  };
}

/** What a credit link holds, read without taking it. */
export function lookGiftLink(token: string, signal?: AbortSignal): Promise<GiftLink> {
  return callEdge(
    "consumer-gift-claim",
    { token, look: true },
    z.object({ gift: giftLinkSchema }),
    { signal },
  ).then((answer) => readGiftLink(answer.gift));
}

/** Takes a credit link. An outcome this build does not know is a failure,
 *  never "claimed": the guest tries again and the server says where it stands. */
export function claimGiftLink(token: string): Promise<{ outcome: "claimed" | "already_claimed"; placeId: string; amountCents: number; currency: string }> {
  return callEdge(
    "consumer-gift-claim",
    { token },
    z.object({
      outcome: z.enum(["claimed", "already_claimed"]),
      place_id: z.string().catch(""),
      amount_cents: z.number().catch(0),
      currency: z.string().catch("mxn"),
    }),
    { mutation: true },
  ).then((r) => ({ outcome: r.outcome, placeId: r.place_id, amountCents: r.amount_cents, currency: r.currency }));
}

/** What the guest reads when a gift link is refused (the deleted web guest app's GIFT_REFUSAL,
 *  the claim side only; `sign_in` never reaches here — useRequireAccount
 *  gates it first). */
export const GIFT_LINK_REFUSAL: Record<string, string> = catalogMap({
  gone: "pay.giftRefusal.gone",
  claimed: "pay.giftRefusal.claimed",
  taken_back: "pay.giftRefusal.taken_back",
  own_gift: "pay.giftRefusal.own_gift",
  // Not final (MESITA-7247): the gift stays open, so Take stays too.
  guest_cap: "pay.giftRefusal.guest_cap",
  too_many_tries: "pay.giftRefusal.too_many_tries",
});
