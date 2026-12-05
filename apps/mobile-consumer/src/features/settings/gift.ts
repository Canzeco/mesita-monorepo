import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import type { TicketStatus } from "@/components/status-box";
import { callEdge } from "@/lib/edge";

import { giftStatus } from "./hub";
import i18n from "@/lib/i18n/config";

const person = z.object({
  name: z.string().catch(""),
  you: z.boolean().catch(false),
}).nullish().catch(null);

const giftSchema = z.object({
  gift_id: z.string(),
  place_id: z.string().catch(""),
  amount_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  status: z.string().catch(""),
  ticket_status: z.string().nullish().catch(null),
  role: z.string().catch(""),
  created_at: z.string().catch(""),
  claimed_at: z.string().nullish().catch(null),
  taken_back_at: z.string().nullish().catch(null),
  entry: z.object({
    kind: z.string().catch(""),
    available_at: z.string().nullish().catch(null),
  }).nullish().catch(null),
  place: z.object({ name: z.string().nullish().catch(null) }).nullish().catch(null),
  sender: person,
  recipient: person,
});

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

/** One gift from the wallet the Tickets page already reads. */
export function getGift(id: string, signal?: AbortSignal): Promise<Gift | null> {
  return callEdge(
    "consumer-wallet-get",
    {},
    z.object({ gifts: z.array(giftSchema).catch([]) }),
    { signal },
  ).then((answer) => {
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
  });
}

function who(person: { name: string; you: boolean } | null, none: string): string {
  if (!person) return none;
  return person.you ? i18n.t("tickets.gift.you") : person.name || none;
}

// In the guest's language (MESITA-5833, the web's tickets.gift); read at render.
export function giftSentence(gift: Gift): string {
  const amount = moneyLabel(gift.amountCents, gift.currency);
  if (gift.sender.you) return i18n.t("tickets.gift.youSent", { amount });
  if (gift.recipient?.you) return i18n.t("tickets.gift.sentYou", { name: gift.sender.name, amount });
  return i18n.t("tickets.gift.theySent", { name: gift.sender.name, amount });
}

export function giftOutcome(gift: Gift): string {
  const amount = moneyLabel(gift.amountCents, gift.currency);
  if (gift.status === "open") return i18n.t("tickets.gift.waitingTake");
  if (gift.status === "taken_back") {
    return gift.sender.you
      ? i18n.t("tickets.gift.youTookBack", { amount })
      : i18n.t("tickets.gift.theyTookBack", { name: gift.sender.name });
  }
  if (gift.recipient?.you) return i18n.t("tickets.gift.youTook", { amount, name: gift.sender.name });
  return i18n.t("tickets.gift.theyTook", { name: who(gift.recipient, i18n.t("tickets.gift.aFriend")), amount });
}

/** A waiting gift stands on Receive. A taken or taken-back gift stands on Receipt. */
export function giftStep(gift: Pick<Gift, "status">): 1 | 2 {
  return gift.status === "open" ? 1 : 2;
}

/** The gift ticket's three steps, as catalog keys (MESITA-5953): Send,
 *  Receive, Receipt in English, "Enviar", "Recibir", "Recibo" in es-MX. */
export const GIFT_STEP_KEYS = ["tickets.gift.stepSend", "tickets.gift.stepReceive", "tickets.gift.stepReceipt"] as const;

/** The tag a date is written in: `lng` when the runtime accepts it, else
 *  "en-US", so a tag that is not BCP-47 reads English instead of throwing a
 *  RangeError (MESITA-5953). "en" is "en-US". */
export function dateTag(lng: string | null | undefined): string {
  if (!lng || lng === "en") return "en-US";
  try {
    new Intl.DateTimeFormat(lng);
    return lng;
  } catch {
    return "en-US";
  }
}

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
