// A place's notification to the guests who hold its Loyalty Card
// (MESITA-8041, Pato 2026-12-26): the send and the list of what was sent.
//
// The send, in order: the words are checked by Edition's text check, the
// place takes its slot of the weekly limit, place_notice_send writes the
// notice and one Me › Notifications row a holder in one transaction, and each
// row is then pushed. Nothing is written when any step before the database
// refuses, and the slot goes back when the database wrote nothing.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";
import { type CheckDeps, checkText, type CheckVerdict, refusalResponse } from "../edition/check.ts";
import { sendPush } from "../notifications/push.ts";

/** The most characters a notification holds: what a phone shows of a push without cutting it. */
export const NOTICE_MAX = 160;
const PAGE = 50;
const PUSH_PAGE = 500;
const PUSH_AT_ONCE = 20;

/** The words as they are stored: one line, single spaces. Null when empty or too long. */
export function noticeText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  return text.length >= 1 && [...text].length <= NOTICE_MAX ? text : null;
}

export type NoticeSend =
  | { outcome: "sent"; id: string; recipients: number; created_at: string; again: boolean }
  | { outcome: "refused"; verdict: CheckVerdict }
  | { outcome: "limit"; retryAt: string | null }
  | { outcome: "off" | "no_holders" | "bad_text" | "bad_request" };

type SendDeps = { check?: CheckDeps };

/** The answer for words Mesita refused, or could not check: 422 text_refused or 503 text_check_unavailable. */
export const noticeRefusal = (verdict: CheckVerdict): Response | null => refusalResponse("text", verdict);

/** One send. `id` is the browser's own id for it, so a second press of one
 *  Send spends one slot and writes one notice. Throws when the limit or the
 *  database could not be reached. */
export async function sendPlaceNotice(
  admin: SupabaseClient,
  input: { id: string; placeId: string; userId: string; text: string },
  deps: SendDeps = {},
): Promise<NoticeSend> {
  const verdict = await checkText(admin, { door: "place-notice", userId: input.userId, placeId: input.placeId }, [input.text], deps.check);
  if (verdict.outcome !== "pass") return { outcome: "refused", verdict };

  const subject = limitSubjectId(input.placeId);
  const slot = await limitTake(admin, "place_notices_per_place_week", subject, input.id);
  if (slot.status === "failed") throw new Error(slot.error);
  if (slot.status === "refused") return { outcome: "limit", retryAt: slot.retryAt };
  const giveBack = async () => {
    try {
      const back = await limitGiveBack(admin, "place_notices_per_place_week", subject, input.id);
      if (!back.ok) console.error("[place-notices]", JSON.stringify({ outcome: "limit_give_back_failed", place_id: input.placeId, error: back.error }));
    } catch (e) {
      console.error("[place-notices]", JSON.stringify({ outcome: "limit_give_back_failed", place_id: input.placeId, error: errorMessage(e) }));
    }
  };

  const { data, error } = await admin.rpc("place_notice_send", { p_id: input.id, p_place_id: input.placeId, p_by: input.userId, p_body: input.text });
  if (error || !data || typeof data !== "object") {
    await giveBack();
    throw new Error(`place_notice_send: ${error?.message ?? "no answer"}`);
  }
  const r = data as Record<string, unknown>;
  if (r.outcome !== "sent") {
    await giveBack();
    return { outcome: r.outcome === "off" || r.outcome === "no_holders" || r.outcome === "bad_text" ? r.outcome : "bad_request" };
  }
  return { outcome: "sent", id: String(r.id), recipients: Number(r.recipients), created_at: String(r.created_at), again: r.again === true };
}

/** Pushes one sent notice to every holder's phones: each Me › Notifications
 *  row once, the place's name as the title and the place's words as the body.
 *  Never throws; a row not pushed is still in the list. */
export async function pushPlaceNotice(admin: SupabaseClient, noticeId: string): Promise<void> {
  try {
    for (let from = 0; ; from += PUSH_PAGE) {
      const { data, error } = await admin
        .from("consumer_notifications")
        .select("id, consumer_id, payload")
        .eq("kind", "place_notice")
        .eq("payload->>key", noticeId)
        .order("id")
        .range(from, from + PUSH_PAGE - 1);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { id: string; consumer_id: string; payload: Record<string, unknown> | null }[];
      for (let i = 0; i < rows.length; i += PUSH_AT_ONCE) {
        await Promise.all(rows.slice(i, i + PUSH_AT_ONCE).map((row) => {
          const body = typeof row.payload?.body === "string" ? row.payload.body : "";
          const place = typeof row.payload?.place_name === "string" ? row.payload.place_name : "Mesita";
          const placeId = typeof row.payload?.place_id === "string" ? row.payload.place_id : "";
          if (!body) return Promise.resolve();
          return sendPush(admin, {
            notificationId: row.id,
            consumerId: row.consumer_id,
            eventType: "place_notice",
            subjectId: noticeId,
            // The place's own words, in the language it wrote them.
            message: () => ({ title: place, body, data: { type: "place_notice", place_id: placeId } }),
          });
        }));
      }
      if (rows.length < PUSH_PAGE) return;
    }
  } catch (e) {
    console.error("[place-notices]", JSON.stringify({ outcome: "push_failed", notice_id: noticeId, error: errorMessage(e) }));
  }
}

export type NoticeRow = { id: string; at: string; body: string; recipients: number };

/** What the place sent, newest first, 50 a page. `before` is the last row's `at`. */
export async function listPlaceNotices(admin: SupabaseClient, placeId: string, before: string | null): Promise<{ rows: NoticeRow[]; next: string | null }> {
  let q = admin.from("place_notices").select("id, body, recipients, created_at").eq("place_id", placeId).order("created_at", { ascending: false }).limit(PAGE + 1);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q;
  if (error) throw new Error(`place_notices: ${error.message}`);
  const all = ((data ?? []) as { id: string; body: string; recipients: number; created_at: string }[]).map((r) => ({ id: r.id, at: r.created_at, body: r.body, recipients: r.recipients }));
  const rows = all.slice(0, PAGE);
  return { rows, next: all.length > PAGE ? rows[rows.length - 1].at : null };
}
