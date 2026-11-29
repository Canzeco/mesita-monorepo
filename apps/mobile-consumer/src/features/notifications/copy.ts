import { moneyLabel } from "@/generated/shared/lib/money";

function text(payload: Record<string, unknown> | null, key: string): string | null {
  const value = payload?.[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function cents(payload: Record<string, unknown> | null): number | null {
  const value = payload?.amount_cents;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function outcome(value: string | null): string {
  switch (value) {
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
    default:
      return "updated your reservation.";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NoticeView = { reservationId: string } | { placeId: string };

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
  if (kind === "ticket_ended") {
    // MESITA-5230: a pay handshake one side left.
    const line = text(payload, "left") === "guest"
      ? "Your ticket ended because you left before paying. Nothing was charged"
      : "Your ticket ended because the waiter left before it was paid. Nothing was charged";
    return { place, sentence: `· ${line}.`, view: null };
  }
  const reservationId = routeId(payload, "reservation_id");
  return { place, sentence: outcome(text(payload, "outcome")), view: reservationId ? { reservationId } : null };
}
