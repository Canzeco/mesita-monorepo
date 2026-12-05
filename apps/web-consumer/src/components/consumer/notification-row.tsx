import { PushLink } from "@/components/consumer/nav/PushLink";
import { useT } from "@/i18n/useT";
import type { ConsumerNotification } from "@/lib/api/notifications";
import { money } from "@/lib/api/wallet";
import { isRouteId } from "@/lib/routes/map";
import { href as hrefTo } from "@/lib/routes/href";
import { timeAgo } from "@/lib/time-ago";
import { cn } from "@/lib/utils";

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

/** Why a ticket_ended row's ticket ended (MESITA-5236): `ended` is waiter,
 *  timer or left; rows from before it carry only `left`. The line reads
 *  "Your ticket at {place} ended: {this}". */
export function ticketEndedReason(payload: unknown): string {
  const ended = payloadString(payload, "ended");
  if (ended === "waiter") return "your waiter cancelled";
  if (ended === "timer") return "time ran out";
  return payloadString(payload, "left") === "guest" ? "you left before paying" : "your waiter left";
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

/** A credit_ready row's line: "MX$550 is ready to spend". */
function creditReadyLabel(payload: unknown): string {
  const cents = payloadNumber(payload, "amount_cents");
  const currency = payloadString(payload, "currency");
  return cents !== null && cents > 0 && currency
    ? `${money(cents, currency)} is ready to spend`
    : "Your credit is ready to spend";
}

/** How long until a bonus lands, from the minutes the row stored at credit:
 *  "in 3 hours", "in 1 hour", "in 20 minutes". */
function bonusWait(minutes: number | null): string {
  if (minutes === null) return "soon";
  if (minutes <= 0) return "now";
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `in ${hours} hour${hours === 1 ? "" : "s"}`;
}

/** A credit_arrived row's words around the place (MESITA-5757):
 *  "MX$1,000 in credits at" · place · ". Bonus of MX$150 in 3 hours." A
 *  purchase with no bonus says the first part only. */
export function creditArrivedWords(payload: unknown): { before: string; after: string } {
  const cents = payloadNumber(payload, "amount_cents");
  const bonus = payloadNumber(payload, "bonus_cents");
  const currency = payloadString(payload, "currency");
  const before = cents !== null && cents > 0 && currency ? `${money(cents, currency)} in credits at` : "Your credits arrived at";
  const after = bonus !== null && bonus > 0 && currency
    ? `. Bonus of ${money(bonus, currency)} ${bonusWait(payloadNumber(payload, "bonus_wait_minutes"))}.`
    : ".";
  return { before, after };
}

/** A bill_paid row's amount, "MX$1,150", the payload's whole cents in its
 *  currency (MESITA-5809): null when the row names no amount. The phone's
 *  twin is apps/mobile-consumer/src/features/notifications/copy.ts. */
export function billPaidAmount(payload: unknown): string | null {
  const cents = payloadNumber(payload, "amount_cents");
  const currency = payloadString(payload, "currency");
  return cents !== null && cents > 0 && currency ? money(cents, currency) : null;
}

// What the place answered, in the guest's words. The writer
// (_shared/reservations/reservation-notification.ts) records one of these outcomes.
/** What the place did, as the end of a sentence that starts with its name
 *  ("Taquería Orinoco confirmed your table."). */
function outcomeSentence(outcome: string | null): string {
  switch (outcome) {
    case "made":
      return "is being asked for your table.";
    case "confirmed":
      return "confirmed your table.";
    case "declined":
      return "couldn't take your table.";
    case "counter_offer":
      return "offered another time.";
    case "change_proposed":
      return "asked to change your table.";
    case "unreachable":
      return "didn't answer when Mesita called.";
    case "unresolved":
      return "didn't confirm your table yet.";
    case "place_cancelled":
      return "cancelled your table.";
    default:
      return "updated your reservation.";
  }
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
  const arrived = n.kind === CREDIT_ARRIVED_KIND;
  const credit = n.kind === CREDIT_READY_KIND || arrived;
  const placeId = payloadString(n.payload, "place_id");
  const place = payloadString(n.payload, "place_name") ?? "Mesita";
  const photo = payloadString(n.payload, "place_photo_url");
  const ticket = n.kind === TICKET_ENDED_KIND;
  const paid = n.kind === BILL_PAID_KIND;
  const paidAmount = paid ? billPaidAmount(n.payload) : null;
  const sentence = paid
    ? `· ${paidAmount ? t("notifications.billPaid", { amount: paidAmount }) : t("notifications.billPaidNoAmount")}`
    : credit
    ? `· ${creditReadyLabel(n.payload)}.`
    : outcomeSentence(payloadString(n.payload, "outcome"));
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
  const when = timeAgo(n.created_at);
  const body = (
    <>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="bg-muted h-11 w-11 shrink-0 rounded-full" aria-hidden />
      )}
      <p className="min-w-0 flex-1 text-sm leading-snug">
        {ticket ? (
          <>
            Your ticket at <span className="font-semibold">{place}</span> ended: {ticketEndedReason(n.payload)}.
          </>
        ) : arrived ? (
          <>
            {creditArrivedWords(n.payload).before} <span className="font-semibold">{place}</span>
            {creditArrivedWords(n.payload).after}
          </>
        ) : (
          <>
            <span className="font-semibold">{place}</span> {sentence}
          </>
        )}{" "}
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
