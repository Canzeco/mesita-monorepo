import { z } from "zod";

import type { TicketEvent } from "@/components/happened";
import { moneyLabel } from "@/generated/shared/lib/money";
import type { WalletRead } from "@/features/wallet";
import { callEdge } from "@/lib/edge";

import { giftStatus, readyIn } from "./hub";
import { moment } from "@/lib/clock";
import i18n from "@/lib/i18n/config";
import { catalogStatus, type CatalogTicketStatus } from "@/lib/ticket-status";

export type Gift = {
  id: string;
  placeId: string;
  place: string;
  amountCents: number;
  currency: string;
  status: string;
  /** The gift's one status, from the catalog (MESITA-5580): the box its row wears. */
  state: CatalogTicketStatus<"gift">;
  testMode: boolean;
  createdAt: string;
  availableAt: string | null;
  claimedAt: string | null;
  takenBackAt: string | null;
  sender: { name: string; you: boolean };
  recipient: { name: string; you: boolean } | null;
};

/** One gift, from the one wallet read the Tickets page already holds. */
export function giftFrom(answer: Pick<WalletRead, "gifts" | "test_mode">, id: string): Gift | null {
  const gift = answer.gifts.find((row) => row.gift_id === id);
  if (!gift) return null;
  return {
    id: gift.gift_id,
    placeId: gift.place_id,
    place: gift.place?.name ?? i18n.t("pay.code.aPlace"),
    amountCents: gift.amount_cents,
    currency: gift.currency,
    status: gift.status,
    state: giftStatus(gift),
    testMode: answer.test_mode,
    createdAt: gift.created_at,
    availableAt: gift.entry?.kind === "gift_in" ? gift.entry.available_at ?? null : null,
    claimedAt: gift.claimed_at ?? null,
    takenBackAt: gift.taken_back_at ?? null,
    sender: gift.sender ?? { name: i18n.t("tickets.gift.someone"), you: false },
    recipient: gift.recipient ?? null,
  };
}

/** The other person, or the word for a friend who gave no name. */
function nameOf(person: { name: string } | null, none: string): string {
  return person?.name || i18n.t(none);
}

export type GiftView = {
  steps: { names: string[]; at: number };
  big: string;
  lines: string[];
  facts: { label: string; value: string; strong?: boolean }[];
  events: TicketEvent[];
  /** What the guest can do with it now. */
  next: "share" | "again" | "spend" | "none";
};

/** THE GIFT TICKET (MESITA-6794), read from where the guest stands: the one
 *  who sent it, or the friend who took it. In the guest's language. */
export function giftView(gift: Gift, now: number = Date.now()): GiftView {
  const t = i18n.t.bind(i18n);
  const amount = moneyLabel(gift.amountCents, gift.currency);
  const at = (iso: string | null) => moment(iso, now);
  const mine = gift.sender.you;
  const toMe = gift.recipient?.you === true;
  const sender = nameOf(gift.sender, "tickets.gift.someone");
  const friend = nameOf(gift.recipient, "tickets.gift.aFriend");
  const open = gift.state.key === "sent";
  const back = gift.state.key === "taken_back";
  const held = gift.availableAt && Date.parse(gift.availableAt) > now ? gift.availableAt : null;
  const sent = { what: mine ? t("tickets.look.madeGift") : t("tickets.look.nameSent", { name: sender }), when: at(gift.createdAt) };
  const sentLabel = catalogStatus("gift", "sent").label;
  if (open) {
    return {
      steps: { names: [sentLabel, catalogStatus("gift", "received").label], at: 1 },
      big: amount,
      lines: [t(mine ? "tickets.look.sendLink" : "tickets.gift.waitingTake")],
      facts: mine ? [{ label: t("tickets.look.fromCredits"), value: amount }] : [{ label: t("tickets.gift.from"), value: sender }],
      events: [sent, { what: t("tickets.look.friendTakes"), when: t("tickets.look.waiting"), state: "next" }],
      next: mine ? "share" : "none",
    };
  }
  if (back) {
    return {
      steps: { names: [sentLabel, gift.state.label], at: 2 },
      big: amount,
      lines: [mine ? t("tickets.look.backYours") : t("tickets.gift.theyTookBack", { name: sender })],
      facts: mine ? [{ label: t("tickets.look.backToCredits"), value: amount }, { label: t("tickets.look.link"), value: t("tickets.look.linkDead") }] : [{ label: t("tickets.gift.from"), value: sender }],
      events: [sent, { what: mine ? t("tickets.look.youTookBack") : t("tickets.look.nameTookBack", { name: sender }), when: at(gift.takenBackAt) }],
      next: mine ? "again" : "none",
    };
  }
  return {
    steps: { names: [sentLabel, gift.state.label], at: 2 },
    big: toMe ? `+${amount}` : amount,
    lines: toMe
      ? [t("tickets.look.giftFrom", { name: sender }), held ? t("tickets.gift.readyIn", { time: readyIn(held, now) }) : t("tickets.look.readySpend")]
      : [t("tickets.look.hasGift", { name: friend })],
    facts: [
      ...(mine ? [{ label: t("tickets.look.fromCredits"), value: amount }] : [{ label: t("tickets.gift.from"), value: sender }]),
      ...(toMe ? [] : [{ label: t("tickets.gift.to"), value: friend }]),
    ],
    events: [sent, { what: toMe ? t("tickets.look.youTookIt") : t("tickets.look.nameTook", { name: friend }), when: at(gift.claimedAt) }],
    next: toMe ? "spend" : mine ? "again" : "none",
  };
}

/** A refused Take back, as catalog keys (MESITA-5833), the web's
 *  pay.giftRefusal; anything else reads pay.send.takeBackFailed. */
export const GIFT_REFUSAL: Record<string, string> = {
  claimed: "pay.giftRefusal.claimed",
  taken_back: "pay.giftRefusal.taken_back",
  gone: "pay.giftRefusal.gone",
};

export function takeBackGift(id: string): Promise<{ amountCents: number; currency: string }> {
  return callEdge(
    "consumer-gift-take-back",
    { gift_id: id },
    z.object({ amount_cents: z.number(), currency: z.string().catch("mxn") }),
    { mutation: true },
  ).then((row) => ({ amountCents: row.amount_cents, currency: row.currency }));
}
