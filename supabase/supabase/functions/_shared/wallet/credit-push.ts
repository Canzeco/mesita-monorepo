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
//   · credit_ready: Pending credit (the bonus, 3 hours after the charge)
//     turned Available. The settle cron writes the rows
//     (wallet_notify_ready_credit_rows) and pushes each. Switch:
//     bonus_credited.
//
// The rows carry the amounts; the push never does (the sender's rule): the
// locked screen says the place and that the credit or the bonus is ready.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type CatchUpSource, expoPost, type Post, type PushEvent, type PushMessage, sendPush } from "../notifications/push.ts";
import type { PushEventType } from "../notifications/policy.ts";

export const CREDIT_ARRIVED_KIND = "credit_arrived";
export const CREDIT_READY_KIND = "credit_ready";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

type CreditKind = typeof CREDIT_ARRIVED_KIND | typeof CREDIT_READY_KIND;

/** The switch each kind answers to (policy.ts). */
export function creditEventType(kind: CreditKind): PushEventType {
  return kind === CREDIT_ARRIVED_KIND ? "voucher_principal_credited" : "bonus_credited";
}

/** The locked-screen text: the place's name over what arrived. No amount. */
export function creditPushMessage(kind: CreditKind, placeName: string | null): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: Record<string, string> = { kind };
  if (name && name !== "(unnamed)") data.place_name = name;
  const body = kind === CREDIT_ARRIVED_KIND ? "Your credits are ready to spend." : "Your bonus is ready to spend.";
  return { title: data.place_name ?? "Mesita", body, data };
}

/** One credit row as a push. Null when the row does not name what it needs. */
export function creditPushEvent(
  kind: CreditKind,
  row: { notificationId: string; consumerId: string; subjectId: string; placeName: string | null },
): PushEvent | null {
  if (!UUID.test(row.notificationId) || !UUID.test(row.consumerId) || !UUID.test(row.subjectId)) return null;
  return {
    notificationId: row.notificationId,
    consumerId: row.consumerId,
    eventType: creditEventType(kind),
    subjectId: row.subjectId,
    message: creditPushMessage(kind, row.placeName),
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
    });
    if (event) await sendPush(admin, event, post);
  } catch {
    console.error("[credit-push] credit_arrived not sent");
  }
}

/** A row wallet_notify_ready_credit_rows wrote. */
export type ReadyRow = { notification_id?: unknown; consumer_id?: unknown; place_id?: unknown; place_name?: unknown };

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
      if (!allowed(creditEventType(kind))) return Promise.resolve([]);
      const owed: PushEvent[] = [];
      for (const row of rows) {
        if (owed.length >= max) break;
        const event = creditPushEvent(kind, {
          notificationId: row.id,
          consumerId,
          subjectId: kind === CREDIT_ARRIVED_KIND ? text(row.payload.key) : text(row.payload.place_id),
          placeName: text(row.payload.place_name) || null,
        });
        if (event) owed.push(event);
      }
      return Promise.resolve(owed);
    },
  };
}

export const creditArrivedCatchUp: CatchUpSource = creditCatchUp(CREDIT_ARRIVED_KIND);
export const bonusReadyCatchUp: CatchUpSource = creditCatchUp(CREDIT_READY_KIND);
