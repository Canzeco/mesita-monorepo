"use client";

// THE GUEST'S PARTNER STANDING, FOR ME (MESITA-5790). One read of
// consumer-partner-get, kept by one key, read by the /me/partners page
// (Me's row shows either way since MESITA-6268): whether the server's `genesis_partners` is on (a
// 404 `not_available` says off) and the guest's live code, if any. The
// console on partners.mesita.ai keeps its own read.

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
  /** The program is on. `code` is the guest's live code, else null. */
  | { kind: "on"; code: string | null };

/** The live code of a standing: only an active one is shared. Pure. */
export function liveCode(standing: PartnerStanding): string | null {
  const code = standing.partner_code;
  return standing.partner && code && code.status === "active"
    ? code.code
    : null;
}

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
      ? { kind: "on", code: liveCode(query.data.standing) }
      : { kind: "off" };
  }
  if (query.error != null) return { kind: "error", reload: query.reload };
  return { kind: "loading" };
}
