// A credit's push (MESITA-5757): its words, its switch, and which of its
// stored rows are still news. The sending itself (the switch, the claim, the
// three tries, Expo, the catch-up loop) is the one sender,
// _shared/notifications/push.ts (MESITA-5723).
//
// Two events, one Me › Notifications row each:
//   · credit_arrived: a voucher purchase was credited. SQL writes the row in
//     the credit's own transaction (wallet_credit_purchase →
//     wallet_notify_purchase_credited), once per purchase (a basket's lead),
//     whoever settles it; the settler that got `credited` asks for the push.
//     Switch: voucher_principal_credited.
//     A won bid's credit (MESITA-6767) is the same row naming its bid_id:
//     its push is the bid's "Accepted your bid. …" and answers to the
//     guest bid switch, bid_guest; its data names the bid, so a tap opens
//     the bid's ticket.
//   · credit_ready: Pending credit (the bonus, 3 hours after a voucher's
//     charge, 1 hour after a bid's)
//     turned Available. The settle cron writes the rows
//     (wallet_notify_ready_credit_rows) and pushes each. Switch:
//     bonus_credited.
//
// The words are ../notifications/push-text.ts (MESITA-5826), in the device's
// language: the place's name is the title ("Mesita" when it has none) and the
// sentence names the amount as moneyLabel writes it, read from the row SQL
// wrote: credit.paid, credit.paid_with_bonus (a purchase with a bonus), and
// credit.bonus, and bid.accepted for a won bid. When the bonus lands is read
// from the row's bonus_wait_minutes (waitText), never typed: a row without it
// names no wait. The push's `data` never carries an amount (the sender's rule).
// A row that does not name its amount is not pushed: a guessed or blank
// number is worse than none.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { DEFAULT_CURRENCY, moneyLabel } from "../core/money-label.ts";
import { type CatchUpSource, expoPost, type Post, type PushEvent, type PushMessage, sendPush } from "../notifications/push.ts";
import type { PushEventType } from "../notifications/policy.ts";
import { type PushLocale, pushText, waitText } from "../notifications/push-text.ts";

export const CREDIT_ARRIVED_KIND = "credit_arrived";
export const CREDIT_READY_KIND = "credit_ready";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

type CreditKind = typeof CREDIT_ARRIVED_KIND | typeof CREDIT_READY_KIND;

/** The switch each kind answers to (policy.ts): a won bid's credit is the
 *  guest bid switch's. */
export function creditEventType(kind: CreditKind, bidId: string | null = null): PushEventType {
  if (kind === CREDIT_ARRIVED_KIND) return bidId ? "bid_guest" : "voucher_principal_credited";
  return "bonus_credited";
}

/** Whole positive cents, or null. */
function cents(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
}

/** What a credit push says: the amount (the credit, or the bonus that
 *  landed), the bonus still to come and the minutes until it lands
 *  (credit_arrived only), the currency, and the bid a won bid's credit names. */
export type CreditAmounts = {
  amountCents: number;
  bonusCents: number | null;
  currency: string;
  waitMinutes?: number | null;
  bidId?: string | null;
};

/** The amounts a row's payload (or the bonus writer's answer) names; null
 *  when it names no amount. */
export function creditAmounts(source: Record<string, unknown>): CreditAmounts | null {
  const amountCents = cents(source.amount_cents);
  if (amountCents === null) return null;
  const currency = text(source.currency) || DEFAULT_CURRENCY;
  const wait = source.bonus_wait_minutes;
  const bidId = text(source.bid_id);
  return {
    amountCents,
    bonusCents: cents(source.bonus_cents),
    currency,
    waitMinutes: typeof wait === "number" && Number.isInteger(wait) ? wait : null,
    bidId: UUID.test(bidId) ? bidId : null,
  };
}

/** The locked-screen text in one language: the place's name over what
 *  arrived, the amount as moneyLabel writes it. `data` names no amount. */
export function creditPushMessage(
  kind: CreditKind,
  placeName: string | null,
  amounts: CreditAmounts,
  locale: PushLocale = "en",
): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: Record<string, string> = { kind };
  if (name && name !== "(unnamed)") data.place_name = name;
  const amount = moneyLabel(amounts.amountCents, amounts.currency);
  const bonus = amounts.bonusCents ? moneyLabel(amounts.bonusCents, amounts.currency) : null;
  const wait = waitText(locale, amounts.waitMinutes);
  const bidId = kind === CREDIT_ARRIVED_KIND ? amounts.bidId ?? null : null;
  if (bidId) data.bid_id = bidId;
  const body = kind === CREDIT_READY_KIND
    ? pushText(locale, "credit.bonus", { amount })
    : bidId && bonus && wait
    ? pushText(locale, data.place_name ? "bid.accepted" : "bid.accepted.unnamed", { amount, bonus, wait })
    : bonus && wait
    ? pushText(locale, "credit.paid_with_bonus", { amount, bonus, wait })
    : pushText(locale, "credit.paid", { amount });
  return { title: data.place_name ?? "Mesita", body, data };
}

/** One credit row as a push. Null when the row does not name what it needs. */
export function creditPushEvent(
  kind: CreditKind,
  row: { notificationId: string; consumerId: string; subjectId: string; placeName: string | null; amounts: CreditAmounts | null },
): PushEvent | null {
  if (!UUID.test(row.notificationId) || !UUID.test(row.consumerId) || !UUID.test(row.subjectId)) return null;
  const amounts = row.amounts;
  if (!amounts) return null;
  return {
    notificationId: row.notificationId,
    consumerId: row.consumerId,
    eventType: creditEventType(kind, kind === CREDIT_ARRIVED_KIND ? amounts.bidId ?? null : null),
    subjectId: row.subjectId,
    message: (locale) => creditPushMessage(kind, row.placeName, amounts, locale),
  };
}

/** What wallet_credit_purchase answers on `credited` (MESITA-5757). */
export type CreditAnswer = { notification_id?: unknown; consumer_id?: unknown; place_id?: unknown };

/** The settler that credited a purchase pushes its credit_arrived row.
 *  The place's name is read from the row SQL wrote. Never throws; a row
 *  that was not written is not pushed. */
export async function sendCreditArrivedPush(
  admin: SupabaseClient,
  answer: unknown,
  post: Post = expoPost,
): Promise<void> {
  try {
    const said = (answer && typeof answer === "object" ? answer : {}) as CreditAnswer;
    const notificationId = text(said.notification_id);
    const consumerId = text(said.consumer_id);
    if (!UUID.test(notificationId) || !UUID.test(consumerId)) return;
    const { data, error } = await admin.from("consumer_notifications")
      .select("payload").eq("id", notificationId).maybeSingle();
    if (error || !data) return;
    const payload = ((data as { payload?: unknown }).payload ?? {}) as Record<string, unknown>;
    const event = creditPushEvent(CREDIT_ARRIVED_KIND, {
      notificationId,
      consumerId,
      subjectId: text(payload.key),
      placeName: text(payload.place_name) || null,
      amounts: creditAmounts(payload),
    });
    if (event) await sendPush(admin, event, post);
  } catch {
    console.error("[credit-push] credit_arrived not sent");
  }
}

/** A row wallet_notify_ready_credit_rows wrote. */
export type ReadyRow = {
  notification_id?: unknown;
  consumer_id?: unknown;
  place_id?: unknown;
  place_name?: unknown;
  amount_cents?: unknown;
  currency?: unknown;
};

/** The settle cron pushes each bonus row it wrote this tick. Answers how
 *  many were offered. Never throws. */
export async function sendBonusReadyPushes(
  admin: SupabaseClient,
  rows: ReadyRow[],
  post: Post = expoPost,
): Promise<number> {
  let offered = 0;
  for (const row of rows) {
    const event = creditPushEvent(CREDIT_READY_KIND, {
      notificationId: text(row.notification_id),
      consumerId: text(row.consumer_id),
      subjectId: text(row.place_id),
      placeName: text(row.place_name) || null,
      amounts: creditAmounts(row as Record<string, unknown>),
    });
    if (!event) continue;
    await sendPush(admin, event, post);
    offered += 1;
  }
  return offered;
}

/** A credit kind's part of the catch-up (a device registering): its rows of
 *  the window whose switch is on, newest first, at most `max`. A credit
 *  that arrived stays news for the window: it is money the guest has. */
function creditCatchUp(kind: CreditKind): CatchUpSource {
  return {
    kind,
    pick(_admin, consumerId, rows, _now, allowed, max) {
      const owed: PushEvent[] = [];
      for (const row of rows) {
        if (owed.length >= max) break;
        const event = creditPushEvent(kind, {
          notificationId: row.id,
          consumerId,
          subjectId: kind === CREDIT_ARRIVED_KIND ? text(row.payload.key) : text(row.payload.place_id),
          placeName: text(row.payload.place_name) || null,
          amounts: creditAmounts(row.payload),
        });
        // Each row's own switch: a won bid's credit is bid_guest's.
        if (event && allowed(event.eventType)) owed.push(event);
      }
      return Promise.resolve(owed);
    },
  };
}

export const creditArrivedCatchUp: CatchUpSource = creditCatchUp(CREDIT_ARRIVED_KIND);
export const bonusReadyCatchUp: CatchUpSource = creditCatchUp(CREDIT_READY_KIND);
