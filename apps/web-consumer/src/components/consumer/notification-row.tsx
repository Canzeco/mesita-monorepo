"use client";

import type { TFunction } from "i18next";
import { Trans } from "react-i18next";
import { SizedImg } from "@mesita/place-profile";
import { PushLink } from "@/components/consumer/nav/PushLink";
import type { ConsumerNotification } from "@/lib/api/notifications";
import { money } from "@/lib/api/wallet";
import { isRouteId } from "@/lib/routes/map";
import { href as hrefTo } from "@/lib/routes/href";
import { timeAgo } from "@/lib/time-ago";
import { cn } from "@/lib/utils";
import { useLocale, useT } from "@/i18n/useT";

// The kinds a booking writes.
export const RESERVATION_KINDS: ReadonlySet<string> = new Set([
  "reservation",
  "booking",
]);

// Pending credit turned Available (MESITA-3293): the settle cron's
// wallet_notify_ready_credit writes one per guest, place and ready time.
export const CREDIT_READY_KIND = "credit_ready";

// A voucher purchase credited (MESITA-5757): wallet_credit_purchase writes one
// per purchase (a basket's lead), whoever settles it.
export const CREDIT_ARRIVED_KIND = "credit_arrived";

// A bill paid (MESITA-5809): pay_bill_pay writes one per bill, whichever side
// paid it. It opens the visit's ticket.
export const BILL_PAID_KIND = "bill_paid";

// A pay handshake one side left (MESITA-5230): _shared/bills/pay-bill.ts ends the
// ticket and writes one per bill.
export const TICKET_ENDED_KIND = "ticket_ended";

/** Why a ticket_ended row's ticket ended (MESITA-5236), as its catalog key
 *  under `me.notifications.ended`: `ended` is waiter, timer or left; rows
 *  from before it carry only `left`. The line reads "Your ticket at {place}
 *  ended: {this}". */
export function ticketEndedReason(payload: unknown): "waiter" | "timer" | "guestLeft" | "waiterLeft" {
  const ended = payloadString(payload, "ended");
  if (ended === "waiter") return "waiter";
  if (ended === "timer") return "timer";
  return payloadString(payload, "left") === "guest" ? "guestLeft" : "waiterLeft";
}

// Every kind Me › Notifications renders (NotificationsClient filters on this
// set); a kind outside it never reaches the list.
export const NOTIFICATION_KINDS: ReadonlySet<string> = new Set([
  ...RESERVATION_KINDS,
  CREDIT_READY_KIND,
  CREDIT_ARRIVED_KIND,
  TICKET_ENDED_KIND,
  BILL_PAID_KIND,
]);

// `payload` is free-form JSON on the row. The two strings a booking row can
// carry — the place's name and a photo — are read loosely; a payload without
// them renders the pin and "Mesita".
function payloadString(payload: unknown, key: string): string | null {
  if (!payload || typeof payload !== "object") return null;
  const v = (payload as Record<string, unknown>)[key];
  return typeof v === "string" && v.length > 0 ? v : null;
}

function payloadNumber(payload: unknown, key: string): number | null {
  if (!payload || typeof payload !== "object") return null;
  const v = (payload as Record<string, unknown>)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** How long until a bonus lands, from the minutes the row stored at credit:
 *  "in 3 hours", "in 1 hour", "in 20 minutes", in the guest's language. */
function bonusWait(t: TFunction, minutes: number | null): string {
  if (minutes === null) return t("me.notifications.wait.soon");
  if (minutes <= 0) return t("me.notifications.wait.now");
  if (minutes < 60) return t("me.notifications.wait.minutes", { count: minutes });
  return t("me.notifications.wait.hours", { count: Math.round(minutes / 60) });
}

/** The outcomes the writer (_shared/reservations/reservation-notification.ts)
 *  records, each a sentence of `me.notifications.outcome` that starts with
 *  the place's name ("Taquería Orinoco confirmed your table."). */
const OUTCOMES: ReadonlySet<string> = new Set([
  "made",
  "confirmed",
  "declined",
  "counter_offer",
  "change_proposed",
  "unreachable",
  "unresolved",
  "place_cancelled",
]);

/** One row's sentence in the guest's language (MESITA-5819): its catalog
 *  key and values, the place's name marked `<place>` so a language may put
 *  it anywhere. Amounts are moneyLabel's, as the push writes them. */
export function notificationSentence(
  n: Pick<ConsumerNotification, "kind" | "payload">,
  t: TFunction,
): { key: string; values: Record<string, string>; bonus: string | null } {
  const payload = n.payload;
  const cents = payloadNumber(payload, "amount_cents");
  const currency = payloadString(payload, "currency");
  const amount = cents !== null && cents > 0 && currency ? money(cents, currency) : null;
  if (n.kind === TICKET_ENDED_KIND) {
    return {
      key: "me.notifications.ticketEnded",
      values: { reason: t(`me.notifications.ended.${ticketEndedReason(payload)}`) },
      bonus: null,
    };
  }
  if (n.kind === CREDIT_ARRIVED_KIND) {
    const bonusCents = payloadNumber(payload, "bonus_cents");
    const bonus =
      bonusCents !== null && bonusCents > 0 && currency
        ? t("me.notifications.arrived.bonus", {
            bonus: money(bonusCents, currency),
            wait: bonusWait(t, payloadNumber(payload, "bonus_wait_minutes")),
          })
        : null;
    return amount
      ? { key: "me.notifications.arrived.amount", values: { amount }, bonus }
      : { key: "me.notifications.arrived.noAmount", values: {}, bonus };
  }
  if (n.kind === BILL_PAID_KIND) {
    // "{place} · MX$1,150 paid." The phone's twin is
    // apps/mobile-consumer/src/features/notifications/copy.ts.
    return amount
      ? { key: "me.notifications.paid.amount", values: { amount }, bonus: null }
      : { key: "me.notifications.paid.noAmount", values: {}, bonus: null };
  }
  if (n.kind === CREDIT_READY_KIND) {
    return amount
      ? { key: "me.notifications.ready.amount", values: { amount }, bonus: null }
      : { key: "me.notifications.ready.noAmount", values: {}, bonus: null };
  }
  const outcome = payloadString(payload, "outcome");
  // No place name: "The place confirmed your table.", the push's own
  // `.unnamed` sentence, never "Mesita" in the place's slot.
  const group = payloadString(payload, "place_name") ? "outcome" : "outcomeUnnamed";
  return {
    key: `me.notifications.${group}.${outcome && OUTCOMES.has(outcome) ? outcome : "other"}`,
    values: {},
    bonus: null,
  };
}

/** A notification, THE INSTAGRAM WAY (MESITA-4000, Pato: "check Instagram
 *  notification for references"): the place's round photo, then one
 *  sentence with the place in bold and how long ago in grey at its end
 *  ("Taquería Orinoco confirmed your table. 2h"), then a small grey button
 *  when the row leads somewhere. In the list box since MESITA-4053; no day
 *  heading. A credit row opens that place's Loyalty Card, where the credit now
 *  reads Available (the Wallet when it names no place). It was an Activity
 *  row with the time on the right until MESITA-4000. */
export function NotificationRow({ n }: { n: ConsumerNotification }) {
  const t = useT();
  const locale = useLocale();
  const credit = n.kind === CREDIT_READY_KIND || n.kind === CREDIT_ARRIVED_KIND;
  const placeId = payloadString(n.payload, "place_id");
  const place = payloadString(n.payload, "place_name") ?? "Mesita";
  const photo = payloadString(n.payload, "place_photo_url");
  const ticket = n.kind === TICKET_ENDED_KIND;
  const paid = n.kind === BILL_PAID_KIND;
  const sentence = notificationSentence(n, t);
  // A booking row opens its reservation (MESITA-4053, decision 2B: the
  // "Next up" card left Notifications, so "confirmed your table" carries
  // View, as the ready-to-spend rows do).
  const reservationId = payloadString(n.payload, "reservation_id");
  // A paid bill opens its visit's ticket (MESITA-5809: the visit is the bill).
  const visitId = payloadString(n.payload, "key");
  // An ended ticket opens Pay's QR, for the next one (MESITA-5236).
  const href = paid
    ? isRouteId(visitId)
      ? hrefTo("visit", { visitId })
      : hrefTo("meTicketsVisits")
    : ticket
    ? hrefTo("payCode")
    : credit
    ? isRouteId(placeId)
      ? hrefTo("walletPlace", { placeId: placeId })
      : hrefTo("pay")
    : isRouteId(reservationId)
      ? hrefTo("reservation", { id: reservationId })
      : undefined;
  const when = timeAgo(n.created_at, undefined, locale);
  const body = (
    <>
      {photo ? (
        <SizedImg src={photo} size="thumb" alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="bg-muted h-11 w-11 shrink-0 rounded-full" aria-hidden />
      )}
      <p className="min-w-0 flex-1 text-sm leading-snug">
        <Trans
          t={t}
          i18nKey={sentence.key}
          values={{ ...sentence.values, place }}
          tOptions={{ interpolation: { escapeValue: true } }}
          components={{ place: <span className="font-semibold" /> }}
        />
        {sentence.bonus ? ` ${sentence.bonus}` : null}{" "}
        <span className="text-muted-foreground tabular-nums">{when}</span>
      </p>
      {href ? (
        <span className="bg-muted text-foreground flex h-8 shrink-0 items-center rounded-lg px-3.5 text-sm font-semibold">
          View
        </span>
      ) : null}
    </>
  );
  const cls = "flex items-center gap-3 px-4 py-2.5";
  return (
    <li>
      {href ? (
        <PushLink href={href} className={cn(cls, "hover:bg-muted/40 active:bg-muted/60 transition")}>
          {body}
        </PushLink>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
