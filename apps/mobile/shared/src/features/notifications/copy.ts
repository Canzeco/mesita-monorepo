import { dateLocale, moneyLabel } from "@/generated/shared/lib/money";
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

/** How long until a bonus lands, the deleted web guest app's bonusWait (notification-row.tsx). */
function bonusWait(minutes: number | null): string {
  if (minutes === null) return i18n.t("me.notifications.wait.soon");
  if (minutes <= 0) return i18n.t("me.notifications.wait.now");
  if (minutes < 60) return i18n.t("me.notifications.wait.minutes", { count: minutes });
  return i18n.t("me.notifications.wait.hours", { count: Math.round(minutes / 60) });
}

const OUTCOMES = new Set(["made", "confirmed", "declined", "counter_offer", "change_proposed", "unreachable", "unresolved", "place_cancelled"]);

/** A catalog line with the web's <place> tags taken off: the phone shows
 *  the sentence as one run of text. */
function say(key: string, values: Record<string, string | number>): string {
  return i18n.t(key, values).replace(/<\/?place>/g, "");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NoticeView =
  | { reservationId: string }
  | { placeId: string }
  | { profileId: string }
  | { payCode: true }
  | { visitId: string }
  | { visits: true }
  | { plan: true }
  | { premierPlaceId: string }
  | { subscribePlaceId: string }
  | { commercePlaceId: string }
  | { guarantorAccountId: string }
  | { bidId: string }
  | { refundId: string }
  | { contact: true };

/** MESITA-7131: a Refund's notices, the pushes' own sentences. */
const REFUND_LINE: Record<string, string> = {
  refund_funded: "notifications.refundFunded",
  refund_not_recovered: "notifications.refundNotRecovered",
  refund_paid: "notifications.refundPaid",
  refund_returned: "notifications.refundReturned",
};

function routeId(payload: Record<string, unknown> | null, key: string): string | null {
  const value = text(payload, key);
  return value && UUID.test(value) ? value : null;
}

/** Where a notice's View goes: read from the payload once, when the list is
 *  read; it does not depend on the language. */
export function noticeView(kind: string, payload: Record<string, unknown> | null): NoticeView | null {
  // MESITA-6767: a bid that ended, and a won bid's credit, open the bid's
  // ticket.
  const bidId = kind === "bid_ended" || kind === "credit_arrived" ? routeId(payload, "bid_id") : null;
  if (bidId) return { bidId };
  // MESITA-7131: locked credit and everything after it open the Refund; a
  // changed bank account, where a guest who did not change it writes.
  const refundId = kind === "credit_locked" ? routeId(payload, "key") : kind in REFUND_LINE ? routeId(payload, "refund_id") : null;
  if (refundId) return { refundId };
  if (kind === "bank_changed") return { contact: true };
  // MESITA-7124: locked credit opens the place's card; an ended account, the
  // place's Commerce page in Business.
  if (kind === "commerce_ended") {
    const commercePlaceId = routeId(payload, "place_id");
    return commercePlaceId ? { commercePlaceId } : null;
  }
  if (kind === "guarantor_debt") {
    // MESITA-7130: what the place they signed for owes, and paying it.
    const guarantorAccountId = routeId(payload, "commerce_account_id");
    return guarantorAccountId ? { guarantorAccountId } : null;
  }
  if (kind === "credit_ready" || kind === "credit_arrived" || kind === "credit_locked") {
    const placeId = routeId(payload, "place_id");
    return placeId ? { placeId } : null;
  }
  if (kind === "bill_paid") {
    // MESITA-5809: it opens the visit's ticket (the visit is the bill).
    // Without one, Tickets › Visits (the web's notification-row, MESITA-6292).
    const visitId = routeId(payload, "key");
    return visitId ? { visitId } : { visits: true };
  }
  if (kind === "premier_renewal_failed" || kind === "premier_ended") {
    // MESITA-6472: the place the Premier is for.
    const profileId = routeId(payload, "place_id");
    return profileId ? { profileId } : null;
  }
  if (kind === "premier_take_over") {
    // MESITA-6479: to the owner, Business › Premier on the web, where the
    // normal subscription Checkout starts.
    const subscribePlaceId = routeId(payload, "place_id");
    return subscribePlaceId ? { subscribePlaceId } : null;
  }
  // A ticket that ended (MESITA-5236): Pay's QR, as on the web.
  if (kind === "ticket_ended") return { payCode: true };
  if (kind === "premier_renewal") {
    // MESITA-6471: the renewal toggle. The owner's is the place's Premier
    // page; the payer's is Me › Plan.
    const placeId = routeId(payload, "place_id");
    return text(payload, "role") === "owner" && placeId ? { premierPlaceId: placeId } : { plan: true };
  }
  const reservationId = routeId(payload, "reservation_id");
  return reservationId ? { reservationId } : null;
}

/** The sentence Me › Notifications shows, the same words as the web's
 *  me.notifications lines (MESITA-5833). Read when the row is drawn
 *  (MESITA-5941), so a language switch in Settings rewrites every row
 *  without a refetch. */
export function noticeSentence(kind: string, payload: Record<string, unknown> | null): string {
  const place = text(payload, "place_name") ?? "Mesita";
  if (kind === "credit_ready") {
    const amount = cents(payload);
    const currency = text(payload, "currency");
    return amount !== null && amount > 0 && currency ? say("me.notifications.ready.amount", { place, amount: moneyLabel(amount, currency) }) : say("me.notifications.ready.noAmount", { place });
  }
  if (kind === "bid_ended") {
    // MESITA-6767, the push's own sentence: "{place} · Your card was
    // declined, …" or "No place accepted your bid. …".
    const line = i18n.t(text(payload, "outcome") === "failed" ? "notifications.bidFailed" : "notifications.bidExpired");
    return text(payload, "outcome") === "failed" && text(payload, "place_name") ? `${place} · ${line}` : line;
  }
  if (kind === "credit_arrived" && routeId(payload, "bid_id")) {
    // MESITA-6767, a won bid's credit: "{place} · Accepted your bid.
    // MX$1,000 in credits now, MX$500 bonus in 1 hour."
    const amount = cents(payload);
    const bonus = num(payload, "bonus_cents");
    const currency = text(payload, "currency");
    if (amount !== null && amount > 0 && bonus !== null && bonus > 0 && currency) {
      return `${place} · ${i18n.t("notifications.bidAccepted", { amount: moneyLabel(amount, currency), bonus: moneyLabel(bonus, currency), wait: bonusWait(num(payload, "bonus_wait_minutes")) })}`;
    }
  }
  if (kind === "credit_arrived") {
    // MESITA-5757, the deleted web guest app's creditArrivedWords: "MX$1,000 in credits at
    // {place}. Bonus of MX$150 in 3 hours."
    const amount = cents(payload);
    const bonus = num(payload, "bonus_cents");
    const currency = text(payload, "currency");
    const arrived = amount !== null && amount > 0 && currency ? say("me.notifications.arrived.amount", { place, amount: moneyLabel(amount, currency) }) : say("me.notifications.arrived.noAmount", { place });
    const extra = bonus !== null && bonus > 0 && currency ? ` ${say("me.notifications.arrived.bonus", { bonus: moneyLabel(bonus, currency), wait: bonusWait(num(payload, "bonus_wait_minutes")) })}` : "";
    return `${arrived}${extra}`;
  }
  if (kind === "bill_paid") {
    // MESITA-5809, the web's bill_paid row: "{place} · MX$1,150 paid." in the
    // app's language.
    const amount = cents(payload);
    const currency = text(payload, "currency");
    const line = amount !== null && amount > 0 && currency
      ? i18n.t("notifications.billPaid", { amount: moneyLabel(amount, currency) })
      : i18n.t("notifications.billPaidNoAmount");
    return `${place} · ${line}`;
  }
  if (kind === "premier_renewal_failed" || kind === "premier_ended") {
    // MESITA-6472, the push's own sentence: "{place} · Premier ended: …".
    return `${place} · ${i18n.t(kind === "premier_ended" ? "notifications.premierEnded" : "notifications.premierRenewalFailed")}`;
  }
  if (kind === "credit_locked" || kind === "commerce_ended") {
    // MESITA-7124, the push's own sentence, with the amount the row holds.
    const amount = cents(payload);
    const currency = text(payload, "currency");
    const held = kind === "credit_locked" && amount !== null && amount > 0 && currency ? `${i18n.t("pay.row.locked", { amount: moneyLabel(amount, currency) })} · ` : "";
    return `${place} · ${held}${i18n.t(kind === "credit_locked" ? "notifications.creditLocked" : "notifications.commerceEnded")}`;
  }
  if (kind in REFUND_LINE) return `${place} · ${i18n.t(REFUND_LINE[kind])}`;
  if (kind === "bank_changed") return i18n.t("notifications.bankChanged");
  if (kind === "guarantor_debt") return `${place} · ${i18n.t("notifications.guarantorDebt")}`;
  if (kind === "premier_take_over") {
    // MESITA-6479, the push's own sentence: "{place} · The Premier a guest …".
    return `${place} · ${i18n.t("notifications.premierTakeOver")}`;
  }
  if (kind === "premier_renewal") {
    // MESITA-6471, the push's premier.renews: "{place} · Your Premier
    // renews on Jun 1, 2027 for US$200." in the app's language; "Max" only
    // for a year of the retired Max (MESITA-7018).
    const amount = cents(payload);
    const currency = text(payload, "currency");
    const tier = num(payload, "tier") === 2 ? "Max" : "Premier";
    const at = text(payload, "renews_at");
    const day = at && !Number.isNaN(Date.parse(at))
      ? new Date(at).toLocaleDateString(dateLocale(i18n.language), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
      : null;
    const line = amount !== null && amount > 0 && currency && day
      ? i18n.t("notifications.premierRenews", { tier, date: day, amount: moneyLabel(amount, currency) })
      : i18n.t("notifications.premierRenewsSoon", { tier });
    return `${place} · ${line}`;
  }
  if (kind === "ticket_ended") {
    // MESITA-5236, the deleted web guest app's ticketEndedReason: "Your ticket at {place} ended:
    // …". Rows from before it carry only `left`.
    const ended = text(payload, "ended");
    const why = ended === "waiter" ? "waiter" : ended === "timer" ? "timer" : text(payload, "left") === "guest" ? "guestLeft" : "waiterLeft";
    return say("me.notifications.ticketEnded", { place, reason: i18n.t(`me.notifications.ended.${why}`) });
  }
  const outcome = text(payload, "outcome");
  const key = outcome && OUTCOMES.has(outcome) ? outcome : "other";
  // No place name: "The place confirmed your table.", the push's own
  // `.unnamed` sentence (the deleted web guest app's notification-row.tsx), never "Mesita" in
  // the place's slot.
  if (!text(payload, "place_name")) return i18n.t(`me.notifications.outcomeUnnamed.${key}`);
  return say(`me.notifications.outcome.${key}`, { place });
}
