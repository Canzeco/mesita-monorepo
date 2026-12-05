"use server";

// Server actions for the `checkout_copy` section of admin-config-get /
// admin-config-update (MESITA-5600): the no-refund statement and the invoice
// line on Buy Credits, and the owner's voucher-refund line (MESITA-5649),
// each in English and Spanish, stored under
// app_config.money_config.checkout_copy. The server validates and merges; a
// save sends only the lines it changes. The card that calls these is a later
// issue; until then the lines read their defaults.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";

type Line = { en: string; es: string };
export type CheckoutCopy = {
  /** The statement that credits are not refundable. */
  no_refund: Line;
  /** "Need an invoice? Ask the restaurant directly." */
  invoice: Line;
  /** MESITA-5649: what a place's owner reads where a refund of a voucher
   *  purchase would be (the Business Console's voucher row, and the 403
   *  staff_only refusal): Mesita makes those. */
  staff_refund: Line;
};
export type CheckoutCopyChanges = { [K in keyof CheckoutCopy]?: Partial<Line> };

/** `maxChars` is the server's length bound for one line. */
type CheckoutCopyAnswer = { config: CheckoutCopy; maxChars: number; updatedAt: string | null };
type CheckoutCopyResult = ActionResult<CheckoutCopyAnswer>;

export async function getCheckoutCopy(): Promise<CheckoutCopyResult> {
  const r = await efInvoke<CheckoutCopyAnswer>("admin-config-get", { section: "checkout_copy" });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: r.data.config, maxChars: r.data.maxChars, updatedAt: r.data.updatedAt ?? null };
}

/** Saves only the lines in `changes`. `expectedUpdatedAt` is the `updatedAt`
 *  the page loaded: a save over a newer one is refused, and the page reloads. */
export async function updateCheckoutCopy(
  changes: CheckoutCopyChanges,
  expectedUpdatedAt: string | null,
): Promise<CheckoutCopyResult> {
  const r = await efInvoke<CheckoutCopyAnswer>("admin-config-update", {
    section: "checkout_copy",
    config: changes,
    ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: r.data.config, maxChars: r.data.maxChars, updatedAt: r.data.updatedAt ?? null };
}
