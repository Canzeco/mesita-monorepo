// _shared/admin/config-section-checkout-copy.ts — the `checkout_copy`
// section (MESITA-5600, Genesis B6).
//
// The two legal lines on Buy Credits, each in English and Spanish:
//
//   no_refund   the statement that credits are not refundable
//   invoice     "Need an invoice? Ask the restaurant directly."
//
// and, beside them (MESITA-5649), the owner's line:
//
//   staff_refund   what a place's owner reads where a refund of a voucher
//                  purchase would be: Mesita makes those
//
// and (MESITA-5670) the line for what a place pays Mesita:
//
//   place_no_refund   no refunds once the place is added or the plan starts
//                     (adding a place, Premier Pro and Max, an upgrade, a
//                     renewal); consumer-place-create-get and
//                     consumer-premier-refill-get answer it
//
// They live under ONE key of app_config.money_config, `checkout_copy`, so no
// column is added and the wallet's one money read (readMoneyConfig) carries
// them to the offer. The rules for a line (text, not empty, one line, at most
// 300 characters) are in _shared/wallet/checkout-copy.ts, shared with that
// reader.
//
// The WRITE is a per-line, per-language merge that REFUSES rather than
// coerces: only the lines sent change, an empty or over-long line is a 400
// (never quietly the default), and every other key of money_config (the
// `money` section's five, sending_live, the settle bounds) stays as stored.
// Like `money`, the merge is read then write, so the write is conditional on
// the row's updated_at: the page's `expectedUpdatedAt` when it sends one,
// else the stamp this handler just read. The loser of a race gets 409
// `config_conflict` and reloads. A sent stamp that is not a timestamp is 400,
// before anything is read (readExpectedUpdatedAt, MESITA-5631).
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import {
  CHECKOUT_COPY_MAX_CHARS,
  type CheckoutCopy,
  checkoutCopyFrom,
  mergeCheckoutCopy,
  validateCheckoutCopyChanges,
} from "../wallet/checkout-copy.ts";
import { readAppConfig, readExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import {
  appConfigMissing,
  type ConfigSection,
  type SectionWriteContext,
} from "./config-section-base.ts";

/** The key of money_config this section owns. */
export const CHECKOUT_COPY_KEY = "checkout_copy";

/** money_config -> the copy the console renders, defaults filled in. */
export function checkoutCopySectionFrom(raw: unknown): CheckoutCopy {
  return checkoutCopyFrom(asRecord(raw)[CHECKOUT_COPY_KEY]);
}

function answer(row: Record<string, unknown>, section: ConfigSection): Response {
  return jsonOk({
    config: checkoutCopySectionFrom(row[section.column]),
    // The console's inputs take their length bound from here, not a copy.
    maxChars: CHECKOUT_COPY_MAX_CHARS,
    updatedAt: row.updated_at,
  });
}

export async function readCheckoutCopySection(
  admin: SupabaseClient,
  section: ConfigSection,
): Promise<Response> {
  const res = await readAppConfig(
    admin,
    `${section.column}, updated_at`,
    section.readError ?? `${section.column}_read`,
  );
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();
  return answer(res.row, section);
}

export async function writeCheckoutCopySection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = readExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  const checked = validateCheckoutCopyChanges(ctx.body.config);
  if (!checked.ok) return jsonError(checked.error, 400);

  const cur = await readAppConfig(ctx.admin, `${section.column}, updated_at`, `${section.column}_read`);
  if (!cur.ok) return cur.response;
  if (!cur.row) return appConfigMissing();
  const readAt = cur.row.updated_at;
  if (expected.stamp === null && typeof readAt !== "string") {
    return jsonError(`${section.column}_read: app_config has no updated_at`, 500);
  }

  // Every other key of money_config stays as stored; under checkout_copy,
  // only the sent lines are laid over.
  const blob = asRecord(cur.row[section.column]);
  const next = { ...blob, [CHECKOUT_COPY_KEY]: mergeCheckoutCopy(blob[CHECKOUT_COPY_KEY], checked.changes) };
  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp ?? readAt as string },
  );
  if (!saved.ok) return saved.response;
  return answer(saved.row, section);
}
