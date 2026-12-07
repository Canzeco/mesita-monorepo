"use client";

// THE GUEST'S PARTNER STANDING, FOR ME (MESITA-5790, MESITA-6280). One read
// of consumer-partner-get, kept by one key, read by the /me/partners page:
// whether the server's `genesis_partners` is on (a 404 `not_available` says
// off), whether the guest is a partner or left, their Stripe status and
// their code.

import {
  apiPartnerGet,
  isPartnersOff,
  type PartnerStanding,
} from "@/lib/api/partners";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useCachedQuery } from "@/lib/use-cached-query";

export const PARTNER_STANDING_KEY = "partner-standing";

/** Kept this long: the program's switch and a new code change rarely. */
const TTL_MS = 10 * 60 * 1000;

/** The read, with "off" as an answer rather than a failure. */
type Answer = { on: false } | { on: true; standing: PartnerStanding };

export type PartnerStandingView =
  /** Not read yet. */
  | { kind: "loading" }
  /** The server's program is off: the page explains only (MESITA-6268). */
  | { kind: "off" }
  /** The read failed: the page offers Try again. */
  | { kind: "error"; reload: () => void }
  /** The program is on: the guest's standing, and a fresh read on demand
   *  (after Generate, or back from Stripe). */
  | { kind: "on"; standing: PartnerStanding; reload: () => void };

/** `enabled` false (signed out) reads nothing and stays loading. */
export function usePartnerStanding(
  enabled: boolean = true,
): PartnerStandingView {
  const getSupabase = useLazyBrowserSupabase();
  const query = useCachedQuery<Answer>(
    enabled ? PARTNER_STANDING_KEY : null,
    () =>
      apiPartnerGet(getSupabase()).then(
        (standing): Answer => ({ on: true, standing }),
        (err: unknown): Answer => {
          if (isPartnersOff(err)) return { on: false };
          throw err;
        },
      ),
    { ttl: TTL_MS },
  );
  if (query.data) {
    return query.data.on
      ? { kind: "on", standing: query.data.standing, reload: query.reload }
      : { kind: "off" };
  }
  if (query.error != null) return { kind: "error", reload: query.reload };
  return { kind: "loading" };
}
