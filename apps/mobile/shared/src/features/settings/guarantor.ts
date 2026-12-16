import { z } from "zod";

import { callEdge, EdgeError, oneOf } from "@/lib/edge";

// A GUARANTOR'S LINK (MESITA-7125): what it shows (consumer-guarantor-link-get)
// and the signature (consumer-guarantor-sign). The person is the signed-in
// account, whose phone was proved by a code; the server checks that, the name
// and the version, and stores who, when and the exact text.

const link = z.object({
  state: oneOf("open", "signed"),
  place_name: z.string(),
  asked_by: z.string().nullish().catch(null),
  terms_version: z.string(),
  text: z.string().min(1),
  signed_at: z.string().nullish().catch(null),
});
export type GuarantorLink = z.infer<typeof link>;

export function readGuarantorLink(key: string, signal?: AbortSignal): Promise<GuarantorLink> {
  return callEdge("consumer-guarantor-link-get", { key }, z.object({ link }), { signal }).then((r) => r.link);
}

export async function signAsGuarantor(key: string, input: { legalName: string; email: string; termsVersion: string }): Promise<void> {
  await callEdge(
    "consumer-guarantor-sign",
    { key, legal_name: input.legalName.trim(), email: input.email.trim() || null, terms_version: input.termsVersion },
    z.object({ signed_at: z.string() }).passthrough(),
    { mutation: true },
  );
}

export const guarantorRefusal = (err: unknown): string => (err instanceof EdgeError ? err.code : "");
