// The sentences the waiter page builds from a server answer (MESITA-5845),
// each from the catalogs in the caller's `t` (useT() in a component; EN_T by
// default, for a test). No sentence is a literal in a page file.

import type { TFunction } from "i18next";
import { VISIT_CANCEL_REASONS } from "@mesita/place-profile/lib/ticket-catalog";
import { EN_T } from "./config";

/** A stored cancel reason's staff label (the catalog's `reason.*`, the same
 *  keys as VISIT_CANCEL_REASONS); null for a key outside the catalog. The
 *  waiter page's one source of a reason's words in every language
 *  (MESITA-5938); English reads as VISIT_CANCEL_REASONS, held by a test. */
export function reasonLabel(reason: string | null | undefined, t: TFunction = EN_T): string | null {
  if (reason == null || !Object.prototype.hasOwnProperty.call(VISIT_CANCEL_REASONS, reason)) return null;
  return t(`reason.${reason}`);
}

/** A refusal's words in the waiter's language: the checkout limit
 *  (MESITA-5762) and every code of the server's REFUSALS (`refusal.*`); a
 *  code the catalogs lack reads as the server's own sentence. */
export function refusalText(r: { code?: string; error: string }, t: TFunction = EN_T): string {
  if (r.code === "checkout_limit") return t("common.checkoutLimit");
  if (!r.code || !/^[a-z_]+$/.test(r.code)) return r.error;
  return t(`refusal.${r.code}`, { defaultValue: r.error });
}

/** A wrong waiter code, with the tries left when the server gives them. */
export function wrongCodeText(left: number | null, t: TFunction = EN_T): string {
  return left === null ? t("guest.wrongRetry") : t("guest.wrong", { count: left });
}

/** Seconds as m:ss. */
export function mmss(secs: number): string {
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}
