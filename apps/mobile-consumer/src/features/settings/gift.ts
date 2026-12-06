import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import type { TicketStatus } from "@/components/status-box";
import type { WalletRead } from "@/features/wallet";
import { callEdge } from "@/lib/edge";

import { giftStatus } from "./hub";
import i18n from "@/lib/i18n/config";
import { dateTag } from "@/lib/i18n/date-tag";

export type Gift = {
  id: string;
  placeId: string;
  place: string;
  amountCents: number;
  currency: string;
  status: string;
  /** The gift's one status, from the catalog (MESITA-5580): the box its row wears. */
  state: TicketStatus;
  role: string;
  createdAt: string;
  availableAt: string | null;
  claimedAt: string | null;
  takenBackAt: string | null;
  sender: { name: string; you: boolean };
  recipient: { name: string; you: boolean } | null;
};

/** One gift, from the one wallet read the Tickets page already holds. */
export function giftFrom(answer: Pick<WalletRead, "gifts">, id: string): Gift | null {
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
    role: gift.role,
    createdAt: gift.created_at,
    availableAt: gift.entry?.kind === "gift_in" ? gift.entry.available_at ?? null : null,
    claimedAt: gift.claimed_at ?? null,
    takenBackAt: gift.taken_back_at ?? null,
    sender: gift.sender ?? { name: i18n.t("tickets.gift.someone"), you: false },
    recipient: gift.recipient ?? null,
  };
}

function who(person: { name: string; you: boolean } | null, none: string): string {
  if (!person) return none;
  return person.you ? i18n.t("tickets.gift.you") : person.name || none;
}

// In the guest's language (MESITA-5833, the web's tickets.gift); read at render.
export function giftSentence(gift: Gift): string {
  const amount = moneyLabel(gift.amountCents, gift.currency);
  if (gift.sender.you) return i18n.t("tickets.gift.youSent", { amount });
  const sender = who(gift.sender, i18n.t("tickets.gift.someone"));
  if (gift.recipient?.you) return i18n.t("tickets.gift.sentYou", { name: sender, amount });
  return i18n.t("tickets.gift.theySent", { name: sender, amount });
}

export function giftOutcome(gift: Gift): string {
  const amount = moneyLabel(gift.amountCents, gift.currency);
  if (gift.status === "open") return i18n.t("tickets.gift.waitingTake");
  if (gift.status === "taken_back") {
    return gift.sender.you
      ? i18n.t("tickets.gift.youTookBack", { amount })
      : i18n.t("tickets.gift.theyTookBack", { name: who(gift.sender, i18n.t("tickets.gift.someone")) });
  }
  if (gift.recipient?.you) return i18n.t("tickets.gift.youTook", { amount, name: who(gift.sender, i18n.t("tickets.gift.someone")) });
  return i18n.t("tickets.gift.theyTook", { name: who(gift.recipient, i18n.t("tickets.gift.aFriend")), amount });
}

/** A waiting gift stands on Receive. A taken or taken-back gift stands on Receipt. */
export function giftStep(gift: Pick<Gift, "status">): 1 | 2 {
  return gift.status === "open" ? 1 : 2;
}

/** The gift ticket's three steps, as catalog keys (MESITA-5953): Send,
 *  Receive, Receipt in English, "Enviar", "Recibir", "Recibo" in es-MX. */
export const GIFT_STEP_KEYS = ["tickets.gift.stepSend", "tickets.gift.stepReceive", "tickets.gift.stepReceipt"] as const;

export { dateTag };

/** The date and time in the phone's language (MESITA-5951): "Sat, Dec 5 ·
 *  7:30 PM", "sáb, 5 dic · 19:30". Empty for no date or one that does not
 *  parse, never "Invalid Date" (MESITA-5954). */
export function giftWhen(iso: string, lng: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const tag = dateTag(lng);
  const day = date.toLocaleDateString(tag, { weekday: "short", month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit" });
  return `${day} · ${time}`;
}

/** How long until `iso`: "5 min", "1 hr", "3 days", in the phone's language
 *  (MESITA-5951, the web's gift-ticket.ts readyIn twin). */
export function readyIn(iso: string, now = Date.now()): string {
  const left = Math.max(Date.parse(iso) - now, 0);
  const minute = 60_000;
  const hour = 60 * minute;
  if (left < hour) return i18n.t("tickets.minutes", { n: Math.max(Math.ceil(left / minute), 1) });
  if (left < 48 * hour) return i18n.t("tickets.hours", { n: Math.round(left / hour) });
  return i18n.t("tickets.days", { n: Math.round(left / (24 * hour)) });
}

export function takeBackGift(id: string): Promise<{ amountCents: number; currency: string }> {
  return callEdge(
    "consumer-gift-take-back",
    { gift_id: id },
    z.object({ amount_cents: z.number(), currency: z.string().catch("mxn") }),
    { mutation: true },
  ).then((row) => ({ amountCents: row.amount_cents, currency: row.currency }));
}
