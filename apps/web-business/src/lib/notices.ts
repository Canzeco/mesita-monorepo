// A place's notification to the guests who hold its Loyalty Card
// (MESITA-8041, MESITA-8067): the shapes business-notices-* answer, and the
// few rules the page needs. Client-safe.

import type { TFunction } from "i18next";

/** The most characters a notification holds. The server refuses more. */
export const NOTICE_MAX = 160;

export type Notice = { id: string; at: string; body: string; recipients: number };
export type NoticesPage = { rows: Notice[]; next: string | null; /** The place's, for the dates. */ timezone: string };

/** As the server stores it: one line, single spaces. */
export const noticeText = (raw: string) => raw.replace(/\s+/g, " ").trim();
/** Characters as the server counts them. */
export const noticeLength = (raw: string) => [...noticeText(raw)].length;

const KNOWN = ["text_refused", "text_check_unavailable", "notice_limit", "no_holders", "off", "bad_text", "viewer_only", "not_available"] as const;

/** A refusal in the owner's language, by the server's code. */
export function noticeError(t: TFunction, code: string | null | undefined): string {
  return t(`rewards.notices.error.${KNOWN.find((k) => k === code) ?? "try_again"}`);
}
