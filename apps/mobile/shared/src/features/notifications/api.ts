import { z } from "zod";

import { callEdge } from "@/lib/edge";

import { noticeView, type NoticeView } from "./copy";

const SHOWN = new Set(["reservation", "booking", "credit_ready", "credit_arrived", "ticket_ended", "bill_paid", "bid_ended", "credit_locked", "commerce_ended", "guarantor_debt", "refund_funded", "refund_not_recovered", "refund_paid", "refund_returned", "bank_changed", "bids_open", "place_reported", "place_notice"]);

/** How many notices one read asks for; a full page means older ones exist. */
export const NOTICES_PAGE = 40;

/** A notice as read: its words are not here but drawn from kind + payload
 *  (noticeSentence), so they follow the app's language (MESITA-5941). */
export type Notice = { id: string; kind: string; when: string; payload: Record<string, unknown> | null; photo: string | null; view: NoticeView | null };

export function listNotices(signal?: AbortSignal): Promise<Notice[]> {
  return callEdge(
    "consumer-notifications-list",
    { limit: NOTICES_PAGE },
    z.object({
      notifications: z
        .array(
          z.object({
            id: z.string(),
            kind: z.string().catch(""),
            created_at: z.string().catch(""),
            payload: z.record(z.string(), z.unknown()).nullish().catch(null),
          }),
        )
        .catch([]),
    }),
    { signal },
  ).then((answer) =>
    answer.notifications.flatMap((row) => {
      if (!SHOWN.has(row.kind)) return [];
      const payload = row.payload ?? null;
      const photo = payload?.place_photo_url;
      return [{ id: row.id, kind: row.kind, when: row.created_at, payload, photo: typeof photo === "string" && photo.length > 0 ? photo : null, view: noticeView(row.kind, payload) }];
    }),
  );
}
