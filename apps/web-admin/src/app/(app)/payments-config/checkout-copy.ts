"use server";

// Server actions for the `checkout_copy` section of admin-config-get /
// admin-config-update (MESITA-5600): the no-refund statement and the invoice
// line on Buy Credits, the owner's voucher-refund line (MESITA-5649), and the
// no-refunds line for adding a place and Premier (MESITA-5670), each in
// English and Spanish, stored under
// app_config.money_config.checkout_copy. The server validates and merges; a
// save sends only the lines it changes. The card that calls these is
// CheckoutCopyCard on Admin › Offers (MESITA-5653).
//
// THE 409. A save carries the `updatedAt` the card loaded, and that stamp is
// the whole app_config row's: a save of the Money card, the flags or any
// other section in between also answers 409 `config_conflict`. Nothing was
// written. This reads the section again and hands the fresh lines back with
// the refusal, so the card shows what is stored now and tells the admin to
// check and save again. It never sends the save a second time by itself: the
// wording is legal text, and a person reads what is stored before writing
// over it.

import { efInvoke } from "@/lib/supabase-ef";
import { copyPayload, noStampRefusal, readCheckoutCopy, readMaxChars, type CheckoutCopy, type CheckoutCopyChanges } from "./checkout-copy-rules";

type CheckoutCopyAnswer = { config?: unknown; maxChars?: unknown; updatedAt?: string | null };

/** What the section holds: the four lines, the server's length bound for one
 *  line, and the stamp a save must carry. */
export type CheckoutCopyLoaded = { config: CheckoutCopy; maxChars: number | null; updatedAt: string | null };

/** A failure keeps the server's code and status, so the card tells a
 *  conflict from a refusal without reading the sentence. `fresh` is the
 *  section read again after a 409, null when that read failed too. */
type CheckoutCopyFailure = { ok: false; error: string; code: string | null; status: number; fresh?: CheckoutCopyLoaded | null };

export type CheckoutCopyResult = ({ ok: true } & CheckoutCopyLoaded) | CheckoutCopyFailure;

/** Shown when the save was refused because the configuration moved. */
const CONFLICT = "Nothing was saved: the configuration changed since this card loaded.";

function loaded(fn: string, data: CheckoutCopyAnswer): CheckoutCopyResult {
  const config = readCheckoutCopy(data.config);
  if (!config) return { ok: false, error: `${fn} answered no checkout copy`, code: null, status: 0 };
  return { ok: true, config, maxChars: readMaxChars(data.maxChars), updatedAt: data.updatedAt ?? null };
}

export async function getCheckoutCopy(): Promise<CheckoutCopyResult> {
  const r = await efInvoke<CheckoutCopyAnswer>("admin-config-get", { section: "checkout_copy" });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, status: r.status };
  return loaded("admin-config-get", r.data);
}

/** Saves only the lines in `changes`. `expectedUpdatedAt` is the `updatedAt`
 *  the card loaded: a save over a newer one is refused (409
 *  `config_conflict`), writes nothing, and comes back with the section as it
 *  is stored now. */
export async function updateCheckoutCopy(
  changes: CheckoutCopyChanges,
  expectedUpdatedAt: string | null,
): Promise<CheckoutCopyResult> {
  const config = copyPayload(changes);
  if (Object.keys(config).length === 0) return { ok: false, error: "Nothing to save.", code: null, status: 0 };
  // MESITA-5887: a save without the stamp would land over whatever is stored,
  // unguarded. It is refused here, never sent.
  const refusal = noStampRefusal(expectedUpdatedAt);
  if (refusal) return { ok: false, error: refusal, code: "no_stamp", status: 0 };
  const r = await efInvoke<CheckoutCopyAnswer>("admin-config-update", {
    section: "checkout_copy",
    config,
    expectedUpdatedAt,
  });
  if (r.ok) return loaded("admin-config-update", r.data);
  if (r.status === 409 || r.code === "config_conflict") {
    const again = await getCheckoutCopy();
    return again.ok
      ? {
          ok: false,
          error: `${CONFLICT} The card has read the stored lines again. Reload, or check them here and save again.`,
          code: "config_conflict",
          status: 409,
          fresh: { config: again.config, maxChars: again.maxChars, updatedAt: again.updatedAt },
        }
      : { ok: false, error: `${CONFLICT} Reload, then save again.`, code: "config_conflict", status: 409, fresh: null };
  }
  return { ok: false, error: r.error, code: r.code, status: r.status };
}
