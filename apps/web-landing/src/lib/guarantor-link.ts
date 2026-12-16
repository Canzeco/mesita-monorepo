import type { SupabaseClient } from "@supabase/supabase-js";

import { EFError, invokeEF } from "@/lib/api/_invoke";

// A GUARANTOR'S LINK ON THE WEB (MESITA-7125): who asks, for which place, and
// the text to sign. One open read, consumer-guarantor-link-get (verify_jwt
// false, open in the anonymous gate), run on the server only: the browser
// never sends the key to Supabase, and nothing here logs it. Signing is the
// phone app's.

export type GuarantorLink =
  | { kind: "open" | "signed"; placeName: string; askedBy: string | null; text: string; signedAt: string | null }
  | { kind: "gone" }
  | { kind: "error" };

type Answer = { link?: { state?: string; place_name?: string | null; asked_by?: string | null; text?: string; signed_at?: string | null } };

/** Exported for the test: a link whose text did not arrive is an error, never
 *  a page that asks for a signature without it. */
export function readGuarantorAnswer(answer: Answer | EFError | null): GuarantorLink {
  if (answer instanceof EFError) return answer.code === "gone" || answer.status === 400 || answer.status === 404 ? { kind: "gone" } : { kind: "error" };
  const link = answer?.link;
  if ((link?.state !== "open" && link?.state !== "signed") || !link.text || !link.place_name) return { kind: "error" };
  return { kind: link.state, placeName: link.place_name, askedBy: link.asked_by ?? null, text: link.text, signedAt: link.signed_at ?? null };
}

export async function getGuarantorLink(client: SupabaseClient, key: string): Promise<GuarantorLink> {
  try {
    return readGuarantorAnswer(await invokeEF<Answer>(client, "consumer-guarantor-link-get", { key }));
  } catch (err) {
    return readGuarantorAnswer(err instanceof EFError ? err : null);
  }
}
