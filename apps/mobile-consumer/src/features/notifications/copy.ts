import { moneyLabel } from "@/generated/shared/lib/money";
import i18n from "@/lib/i18n/config";

function text(payload: Record<string, unknown> | null, key: string): string | null {
  const value = payload?.[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(payload: Record<string, unknown> | null, key: string): number | null {
  const value = payload?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function cents(payload: Record<string, unknown> | null): number | null {
  return num(payload, "amount_cents");
}

/** How long until a bonus lands, the web's bonusWait (notification-row.tsx). */
function bonusWait(minutes: number | null): string {
  if (minutes === null) return "soon";
  if (minutes <= 0) return "now";
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `in ${hours} hour${hours === 1 ? "" : "s"}`;
}

function outcome(value: string | null): string {
  switch (value) {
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NoticeView = { reservationId: string } | { placeId: string } | { payCode: true } | { visitId: string };

function routeId(payload: Record<string, unknown> | null, key: string): string | null {
  const value = text(payload, key);
  return value && UUID.test(value) ? value : null;
}

/** The sentence Me › Notifications shows, the same words as the web. */
export function noticeSentence(kind: string, payload: Record<string, unknown> | null): { place: string; sentence: string; view: NoticeView | null } {
  const place = text(payload, "place_name") ?? "Mesita";
  if (kind === "credit_ready") {
    const amount = cents(payload);
    const currency = text(payload, "currency");
    const line = amount !== null && amount > 0 && currency ? `${moneyLabel(amount, currency)} is ready to spend` : "Your credit is ready to spend";
    const placeId = routeId(payload, "place_id");
    return { place, sentence: `· ${line}.`, view: placeId ? { placeId } : null };
  }
  if (kind === "credit_arrived") {
    // MESITA-5757, the web's creditArrivedWords: "MX$1,000 in credits at
    // {place}. Bonus of MX$150 in 3 hours."
    const amount = cents(payload);
    const bonus = num(payload, "bonus_cents");
    const currency = text(payload, "currency");
    const before = amount !== null && amount > 0 && currency ? `${moneyLabel(amount, currency)} in credits at` : "Your credits arrived at";
    const sentence = bonus !== null && bonus > 0 && currency ? `Bonus of ${moneyLabel(bonus, currency)} ${bonusWait(num(payload, "bonus_wait_minutes"))}.` : "";
    const placeId = routeId(payload, "place_id");
    return { place: `${before} ${place}.`, sentence, view: placeId ? { placeId } : null };
  }
  if (kind === "bill_paid") {
    // MESITA-5809, the web's bill_paid row: "{place} · MX$1,150 paid." in the
    // app's language; it opens the visit's ticket (the visit is the bill).
    const amount = cents(payload);
    const currency = text(payload, "currency");
    const line = amount !== null && amount > 0 && currency
      ? i18n.t("notifications.billPaid", { amount: moneyLabel(amount, currency) })
      : i18n.t("notifications.billPaidNoAmount");
    const visitId = routeId(payload, "key");
    return { place, sentence: `· ${line}`, view: visitId ? { visitId } : null };
  }
  if (kind === "ticket_ended") {
    // MESITA-5236, the web's ticketEndedReason: "Your ticket at {place} ended:
    // …". Rows from before it carry only `left`.
    const ended = text(payload, "ended");
    const why = ended === "waiter" ? "your waiter cancelled" : ended === "timer" ? "time ran out" : text(payload, "left") === "guest" ? "you left before paying" : "your waiter left";
    return { place: `Your ticket at ${place}`, sentence: `ended: ${why}.`, view: { payCode: true } };
  }
  const reservationId = routeId(payload, "reservation_id");
  return { place, sentence: outcome(text(payload, "outcome")), view: reservationId ? { reservationId } : null };
}
