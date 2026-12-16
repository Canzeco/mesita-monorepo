// WHO HEARS THAT A COMMERCE ACCOUNT ENDED (MESITA-7124). SQL writes the Me ›
// Notifications rows in the end's own transaction (commerce_account_terminate),
// one per person, and answers them; each is one push, switch commerce_ended
// (../notifications/policy.ts):
//
//   credit_locked   a guest with credit there: "{Place} · Your credit is
//                   locked. Mesita pays you when the restaurant pays Mesita."
//   commerce_ended  the place's owner and editors, not whoever ended it:
//                   "{Place} · Your Commerce account ended. Credit sales are off."
//   guarantor_debt  who signed to answer for it, when it owes (MESITA-7130):
//                   "{Place} · Its Commerce account ended and it owes Mesita.
//                   You signed as its guarantor."
//
// No amount and no date: the app shows the amount, and nobody knows the date.
// A device that registers later gets the same rows from the catch-up.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { trimmedText } from "../core/input.ts";
import { type CatchUpSource, expoPost, type Post, type PushEvent, sendPush } from "../notifications/push.ts";
import { isUuid } from "../places/place-id.ts";
import { pushText } from "../notifications/push-text.ts";

const KINDS = ["credit_locked", "commerce_ended", "guarantor_debt"] as const;
type CommerceNoticeKind = typeof KINDS[number];
const WORDS = { credit_locked: "commerce.credit_locked", commerce_ended: "commerce.ended", guarantor_debt: "commerce.guarantor_debt" } as const;

/** One notice row as a push; null when it names no person, place or kind it
 *  knows. Pure. */
export function commerceNoticeEvent(row: Record<string, unknown>): PushEvent | null {
  const kind = row.kind as CommerceNoticeKind;
  const payload = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
  const id = trimmedText(row.id);
  const consumerId = trimmedText(row.consumer_id);
  const placeId = trimmedText(payload.place_id);
  if (!KINDS.includes(kind) || !isUuid(id) || !isUuid(consumerId) || !isUuid(placeId)) return null;
  const name = trimmedText(payload.place_name).slice(0, 80);
  const key = trimmedText(payload.key);
  return {
    notificationId: id,
    consumerId,
    eventType: "commerce_ended",
    subjectId: key || placeId,
    message: (locale) => ({
      title: name || "Mesita",
      body: pushText(locale, WORDS[kind]),
      // MESITA-7131: locked credit opens its Refund, whose id is the key.
      data: { kind, place_id: placeId, ...(kind === "credit_locked" && isUuid(key) ? { refund_id: key } : {}) },
    }),
  };
}

/** Pushes the rows commerce_account_terminate just wrote. Never throws. */
export async function sendCommerceNotices(admin: SupabaseClient, rows: unknown, post: Post = expoPost): Promise<void> {
  for (const row of Array.isArray(rows) ? rows : []) {
    const event = commerceNoticeEvent((row ?? {}) as Record<string, unknown>);
    if (event) await sendPush(admin, event, post);
  }
}

function catchUp(kind: CommerceNoticeKind): CatchUpSource {
  return {
    kind,
    pick(_admin, consumerId, rows, _now, allowed, max) {
      if (!allowed("commerce_ended")) return Promise.resolve([]);
      const events = rows.map((r) => commerceNoticeEvent({ id: r.id, consumer_id: consumerId, kind, payload: r.payload }));
      return Promise.resolve(events.filter((e): e is PushEvent => e !== null).slice(0, max));
    },
  };
}
export const creditLockedCatchUp = catchUp("credit_locked");
export const commerceEndedCatchUp = catchUp("commerce_ended");
export const guarantorDebtCatchUp = catchUp("guarantor_debt");
