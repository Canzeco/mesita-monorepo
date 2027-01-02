// cron-reservations-retry · the sweep (MESITA-5448): every step the
// cron runs (retry-sweep-steps.ts), in its load-bearing order (see the
// function's header), ending with the wakes that hand due errands back to
// internal-reservation-call-place.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import type { EFEnv } from "../core/auth.ts";
import { readReservationsConfig } from "./reservations-config.ts";
import { hasLiveWork } from "./reservation-doc.ts";
import { supabaseOutcomeStore } from "./reservation-call-outcome.ts";
import { STALE_CLAIM_MS } from "./call-outcome-sweep.ts";
import {
  expireChanges,
  expireTickets,
  readOwedOutcomes,
  reapClaims,
  releaseClaims,
  releaseOffers,
  skipMoot,
  type Sweep,
  wakeBookings,
  wakeNotices,
} from "./retry-sweep-steps.ts";

// The backstop only (expireTickets): the protocol's own line is before the table's
// time, retry.expireBeforeMinutes. Mirrors the app's passed-grace window.
const EXPIRE_AFTER_MS = 4 * 3600_000;

/** One sweep over every parked leg, at most `limit` rows per step. */
export async function sweepReservations(
  admin: SupabaseClient,
  env: EFEnv,
  limit: number,
): Promise<Response> {
  const now = new Date();

  // Every step below acts only on live work, so ask once: ~17 statements a
  // minute on an idle reservation table made 1.2M scans of a 30-row table
  // (MESITA-5451).
  if (!(await hasLiveWork(admin))) return json({ ok: true, idle: true });

  // The retry numbers decide who expires (expireTickets). A failed read stops
  // the sweep here, as every other failed read in it does: nothing ends and
  // nothing is woken by the seeds in place of what Admin › Reservations
  // saved, and the next minute reads again (MESITA-5641).
  const cfgRead = await readReservationsConfig(admin);
  if (!cfgRead.ok) throw new Error(`reservations config read failed: ${cfgRead.error}`);

  const sweep: Sweep = {
    admin,
    env,
    store: supabaseOutcomeStore(admin),
    retry: cfgRead.config.retry,
    limit,
    now,
    nowIso: now.toISOString(),
    expiryFloor: new Date(now.getTime() - EXPIRE_AFTER_MS).toISOString(),
    staleClaim: new Date(now.getTime() - STALE_CLAIM_MS).toISOString(),
    failed: [],
  };

  // The order is the protocol: what ends a ticket runs before what would ring
  // it, and a call already placed is read before a claim is let go.
  const offers_released = await releaseOffers(sweep);
  const changes_expired = await expireChanges(sweep);
  const expiry = await expireTickets(sweep);
  const moot_notices = await skipMoot(sweep);
  const reaped = await reapClaims(sweep);
  const owed = await readOwedOutcomes(sweep);
  const claims_released = await releaseClaims(sweep);
  let bookings;
  try {
    bookings = await wakeBookings(sweep);
  } catch (e) {
    return json({ ok: false, error: errorMessage(e) }, 500);
  }
  const notices = await wakeNotices(sweep);

  return json({
    ok: true,
    offers_released,
    changes_expired,
    ...expiry,
    moot_notices,
    reaped,
    owed,
    claims_released,
    bookings,
    notices,
    failed: sweep.failed,
  });
}
