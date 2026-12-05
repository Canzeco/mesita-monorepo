import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { callEdge, EdgeError } from "@/lib/edge";

// ME › PARTNERS (Genesis I4, MESITA-5790), the web's usePartnerStanding:
// one read of consumer-partner-get, kept by one key, for Me's Partners row
// and its page. A 404 `not_available` says the server's genesis_partners is
// off: Me shows no box then. The console itself is partners.mesita.ai, in
// the browser.

/** The partner console, opened in the browser. */
export const PARTNERS_URL = "https://partners.mesita.ai";

const standingSchema = z.object({
  partner: z.boolean().catch(false),
  partner_code: z
    .object({ code: z.string(), status: z.string().catch("") })
    .nullish()
    .catch(null),
});

export type PartnerStanding = { on: false } | { on: true; code: string | null };

/** The read, with "off" as an answer rather than a failure. Only a live
 *  (active) code of a current partner is shared. */
export function readPartnerStanding(signal?: AbortSignal): Promise<PartnerStanding> {
  return callEdge("consumer-partner-get", {}, standingSchema, { signal }).then(
    (answer): PartnerStanding => ({
      on: true,
      code: answer.partner && answer.partner_code?.status === "active" ? answer.partner_code.code : null,
    }),
    (err: unknown): PartnerStanding => {
      if (isPartnersOff(err)) return { on: false };
      throw err;
    },
  );
}

/** The program is off on the server (`genesis_partners`). Pure. */
export function isPartnersOff(err: unknown): boolean {
  return err instanceof EdgeError && err.status === 404 && err.code === "not_available";
}

/** Kept this long: the switch and a new code change rarely. */
const STALE_MS = 10 * 60 * 1000;

export function usePartnerStanding(enabled: boolean) {
  return useQuery({
    queryKey: ["partner-standing"],
    queryFn: ({ signal }) => readPartnerStanding(signal),
    enabled,
    staleTime: STALE_MS,
  });
}
