// A failed Premier renewal, told (MESITA-6472, pricing plan step 10).
//
// Stripe retries a failed renewal on its own schedule; the row is `past_due`
// and the place keeps its tier (premier_active counts past_due). Stripe
// dunning cancels the subscription after the last retry; the row turns
// `canceled` and the level drops. Both are premier_subscription_sync's
// (subscription-events.ts). This file only says who is told, and how:
//
//   renewal failed   (Stripe past_due or unpaid)    premier_renewal_failed,
//                    once per invoice: Stripe's retries of the same invoice
//                    and replays of the same event write nothing more
//   retries ran out  (Stripe canceled, cancellation_details.reason
//                    payment_failed)                premier_ended, once
//
// The payer: one Me › Notifications row and one push (switch premier_billing,
// on by default); Stripe's own emails reach them too. The owner, when the
// place's live owner is not the payer: one row in premier_owner_emails, the
// outbox a Mesita email sender drains. No email provider key exists yet
// (needs Pato), so those rows wait with emailed_at null.
//
// SQL writes both, once per key (premier_subscription_notice); the push is
// the one sender's (../notifications/push.ts), whose claim makes a second ask
// send nothing.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type CatchUpSource, expoPost, type Post, type PushEvent, type PushMessage, sendPush } from "../notifications/push.ts";
import { type PushLocale, pushText } from "../notifications/push-text.ts";

export const RENEWAL_FAILED_KIND = "premier_renewal_failed";
export const PREMIER_ENDED_KIND = "premier_ended";
export type PremierNoticeKind = typeof RENEWAL_FAILED_KIND | typeof PREMIER_ENDED_KIND;

/** One notice a subscription row is owed: `key` names its occurrence (the
 *  failed invoice; `end` for the end). */
export type PremierNotice = { kind: PremierNoticeKind; rowId: string; key: string };

/** Writes the notice once and pushes the payer. Throws only when the notice
 *  could not be written, so the event is delivered again. */
export type PremierNoticeSender = (notice: PremierNotice) => Promise<void>;

type Obj = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function idOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") return text((v as Obj).id);
  return "";
}

/** What a subscription read back from Stripe owes its row's people. Pure.
 *  `past_due` / `unpaid`: a renewal failed, keyed by the invoice Stripe is
 *  retrying (its period end without one). `canceled` because a payment
 *  failed: the retries ran out. Anything else, a cancellation the payer or
 *  the owner asked for included, owes nothing. */
export function premierNoticeOf(rowId: string, sub: Obj): PremierNotice | null {
  if (!UUID.test(rowId)) return null;
  const status = sub.status;
  if (status === "past_due" || status === "unpaid") {
    const invoice = idOf(sub.latest_invoice);
    const item = ((sub.items as Obj | undefined)?.data as Obj[] | undefined)?.[0];
    const periodEnd = item?.current_period_end ?? sub.current_period_end;
    const key = invoice || (typeof periodEnd === "number" ? `period-${periodEnd}` : "");
    return key ? { kind: RENEWAL_FAILED_KIND, rowId, key: key.slice(0, 120) } : null;
  }
  if (status === "canceled") {
    const reason = ((sub.cancellation_details ?? null) as Obj | null)?.reason;
    return reason === "payment_failed" ? { kind: PREMIER_ENDED_KIND, rowId, key: "end" } : null;
  }
  return null;
}

/** The locked-screen text in one language: the place's name over the
 *  sentence. `data` holds short words only: the kind and the place's name. */
export function premierNoticeMessage(kind: PremierNoticeKind, placeName: string | null, locale: PushLocale = "en"): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: Record<string, string> = { kind };
  if (name && name !== "(unnamed)") data.place_name = name;
  const body = pushText(locale, kind === RENEWAL_FAILED_KIND ? "premier.renewal_failed" : "premier.ended");
  return { title: data.place_name ?? "Mesita", body, data };
}

/** One notice row as a push; null when it does not name what it needs. */
export function premierNoticePushEvent(kind: PremierNoticeKind, row: { notificationId: string; consumerId: string; payload: Obj }): PushEvent | null {
  const subjectId = text(row.payload.subscription_id);
  if (!UUID.test(row.notificationId) || !UUID.test(row.consumerId) || !UUID.test(subjectId)) return null;
  const placeName = text(row.payload.place_name) || null;
  return {
    notificationId: row.notificationId,
    consumerId: row.consumerId,
    eventType: "premier_billing",
    subjectId,
    message: (locale) => premierNoticeMessage(kind, placeName, locale),
  };
}

type NoticeAnswer = { ok?: boolean; code?: string; payer_id?: string | null; notification_id?: string | null; owner_email_id?: string | null };

/** The sender on the database: premier_subscription_notice writes the rows
 *  once per key, then the payer's row is pushed. */
export function premierNoticeSender(admin: SupabaseClient, post: Post = expoPost): PremierNoticeSender {
  return async (notice) => {
    const { data, error } = await admin.rpc("premier_subscription_notice", { p_row_id: notice.rowId, p_kind: notice.kind, p_key: notice.key });
    if (error) throw new Error(`premier_subscription_notice: ${error.message}`);
    const answer = (data ?? {}) as NoticeAnswer;
    console.log("[premier-notice]", JSON.stringify({ row_id: notice.rowId, kind: notice.kind, ok: answer.ok ?? false, code: answer.code ?? null, owner_email: Boolean(answer.owner_email_id) }));
    const nid = text(answer.notification_id);
    const payer = text(answer.payer_id);
    if (answer.ok !== true || !nid || !payer) return;
    const read = await admin.from("consumer_notifications").select("payload").eq("id", nid).maybeSingle();
    if (read.error || !read.data) return;
    const payload = ((read.data as { payload?: unknown }).payload ?? {}) as Obj;
    const event = premierNoticePushEvent(notice.kind, { notificationId: nid, consumerId: payer, payload });
    if (event) await sendPush(admin, event, post);
  };
}

/** The catch-up (a device registering): the window's rows of one kind whose
 *  switch is on, newest first, at most `max`. */
function noticeCatchUp(kind: PremierNoticeKind): CatchUpSource {
  return {
    kind,
    pick(_admin, consumerId, rows, _now, allowed, max) {
      if (!allowed("premier_billing")) return Promise.resolve([]);
      const owed: PushEvent[] = [];
      for (const row of rows) {
        if (owed.length >= max) break;
        const event = premierNoticePushEvent(kind, { notificationId: row.id, consumerId, payload: row.payload });
        if (event) owed.push(event);
      }
      return Promise.resolve(owed);
    },
  };
}

export const premierRenewalFailedCatchUp: CatchUpSource = noticeCatchUp(RENEWAL_FAILED_KIND);
export const premierEndedCatchUp: CatchUpSource = noticeCatchUp(PREMIER_ENDED_KIND);

// ── The owner's take-over offer (MESITA-6479) ───────────────────────────────
//
// A guest's subscription on a claimed place ended (canceled at Stripe) and
// the owner scheduled no take-over: the place is Standard until the owner
// subscribes. premier_take_over_notice writes the owner's Me › Notifications
// row once per ended row (and nothing when the place has no live owner, the
// owner paid it, or a take-over or another live row holds the place); then
// the owner is pushed, behind the same premier_billing switch. The row opens
// Business › Premier, the normal subscription Checkout.

export const TAKE_OVER_KIND = "premier_take_over";

/** Offers the owner the ended row's place once. Throws only when the offer
 *  could not be written, so the event is delivered again. */
export type PremierTakeOverSender = (rowId: string) => Promise<void>;

/** The locked-screen text: the place's name over premier.take_over. `data`
 *  holds the kind and the place's name only. */
export function premierTakeOverMessage(placeName: string | null, locale: PushLocale = "en"): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: Record<string, string> = { kind: TAKE_OVER_KIND };
  if (name && name !== "(unnamed)") data.place_name = name;
  return { title: data.place_name ?? "Mesita", body: pushText(locale, "premier.take_over"), data };
}

/** One premier_take_over row as a push; null when it does not name what it
 *  needs. The subject is the ended subscription row. */
export function premierTakeOverPushEvent(row: { notificationId: string; consumerId: string; payload: Obj }): PushEvent | null {
  const subjectId = text(row.payload.subscription_id);
  if (!UUID.test(row.notificationId) || !UUID.test(row.consumerId) || !UUID.test(subjectId) || !UUID.test(text(row.payload.place_id))) return null;
  const placeName = text(row.payload.place_name) || null;
  return {
    notificationId: row.notificationId,
    consumerId: row.consumerId,
    eventType: "premier_billing",
    subjectId,
    message: (locale) => premierTakeOverMessage(placeName, locale),
  };
}

type TakeOverAnswer = { ok?: boolean; code?: string; owner_id?: string | null; notification_id?: string | null; new?: boolean };

/** The sender on the database: premier_take_over_notice writes the owner's
 *  row once, then it is pushed (the one sender claims it once). */
export function premierTakeOverSender(admin: SupabaseClient, post: Post = expoPost): PremierTakeOverSender {
  return async (rowId) => {
    if (!UUID.test(rowId)) return;
    const { data, error } = await admin.rpc("premier_take_over_notice", { p_row_id: rowId });
    if (error) throw new Error(`premier_take_over_notice: ${error.message}`);
    const answer = (data ?? {}) as TakeOverAnswer;
    console.log("[premier-take-over]", JSON.stringify({ row_id: rowId, ok: answer.ok ?? false, code: answer.code ?? null, new: answer.new ?? false }));
    const nid = text(answer.notification_id);
    const owner = text(answer.owner_id);
    if (answer.ok !== true || !nid || !owner) return;
    const read = await admin.from("consumer_notifications").select("payload").eq("id", nid).maybeSingle();
    if (read.error || !read.data) return;
    const payload = ((read.data as { payload?: unknown }).payload ?? {}) as Obj;
    const event = premierTakeOverPushEvent({ notificationId: nid, consumerId: owner, payload });
    if (event) await sendPush(admin, event, post);
  };
}

/** The catch-up (a device registering): the owner's recent offers. */
export const premierTakeOverCatchUp: CatchUpSource = {
  kind: TAKE_OVER_KIND,
  pick(_admin, consumerId, rows, _now, allowed, max) {
    if (!allowed("premier_billing")) return Promise.resolve([]);
    const owed: PushEvent[] = [];
    for (const row of rows) {
      if (owed.length >= max) break;
      const event = premierTakeOverPushEvent({ notificationId: row.id, consumerId, payload: row.payload });
      if (event) owed.push(event);
    }
    return Promise.resolve(owed);
  },
};
