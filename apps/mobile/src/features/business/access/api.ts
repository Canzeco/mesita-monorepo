import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// The frame's two reads: who the caller is to Business, and one place.

const identitySchema = z.object({
  email: z.string().nullish().catch(null),
  isSuperAdmin: z.boolean().catch(false),
  places: z
    .array(
      z.object({
        place_id: z.string(),
        name: z.string().nullish().catch(null),
        photo: z.string().nullish().catch(null),
        state: z.string().catch(""),
        role: z.enum(["owner", "editor", "viewer"]).nullish().catch(null),
        decision_note: z.string().nullish().catch(null),
        onboarding: z.object({ ever_approved_line: z.boolean().nullable().catch(null) }).nullish().catch(null),
      }),
    )
    .catch([]),
  flags: z.record(z.string(), z.boolean()).catch({}),
  /** Present only when taking the caller's team invites failed (MESITA-6171); the rest is still true. */
  invite_error: z.string().nullish().catch(null),
});

export type BusinessIdentity = z.infer<typeof identitySchema>;
export type IdentityPlace = BusinessIdentity["places"][number];

/** business-identity-get: also makes the account on a first Google sign-in
 *  and takes the caller's open team invites. */
export function getIdentity(signal?: AbortSignal): Promise<BusinessIdentity> {
  return callBusiness("business-identity-get", {}, identitySchema, { signal });
}

/** The web's placeOnboarded: only a "never" hides Payments. */
export function onboarded(place: Pick<IdentityPlace, "onboarding">): boolean {
  return place.onboarding?.ever_approved_line !== false;
}

const placeSchema = z.object({
  place: z.object({
    id: z.string(),
    name: z.string().nullish().catch(null),
    profile_photo: z.string().nullish().catch(null),
    photos: z.array(z.string()).nullish().catch(null),
  }),
  role: z.string().nullish().catch(null),
  can_sell: z.boolean().nullish().catch(null),
  onboarding: z
    .object({
      stripe_ready: z.boolean().nullable().catch(null),
      credit_account_signed: z.boolean().nullable().catch(null),
      has_approved_line: z.boolean().nullable().catch(null),
      ever_approved_line: z.boolean().nullable().catch(null),
    })
    .partial()
    .nullish()
    .catch(null),
  credit_decision: z
    .object({
      line_id: z.string(),
      decision: z.enum(["approved", "rejected"]),
      usd_cents: z.number().nullish().catch(null),
      local_cents: z.number().catch(0),
      currency: z.string().catch("MXN"),
      note: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null),
});

export type FramePlace = {
  id: string;
  name: string | null;
  photo: string | null;
  role: "owner" | "editor" | "viewer" | "superadmin";
  connectStripe: boolean;
  onboarded: boolean;
  /** The three Payments steps; each null when its read failed. */
  onboarding: { stripe_ready: boolean | null; credit_account_signed: boolean | null; has_approved_line: boolean | null; ever_approved_line: boolean | null };
  creditDecision: CreditDecision | null;
};

/** The newest credit line decision nobody who runs the place has read yet. */
export type CreditDecision = { lineId: string; decision: "approved" | "rejected"; usdCents: number | null; localCents: number; currency: string; note: string | null };

/** business-place-get, read for the frame: whoever runs the place and Mesita
 *  staff; anyone else is a 404 (EdgeError). */
export async function getFramePlace(placeId: string, signal?: AbortSignal): Promise<FramePlace> {
  const r = await callBusiness("business-place-get", { place_id: placeId }, placeSchema, { signal });
  return {
    id: r.place.id,
    name: r.place.name ?? null,
    photo: r.place.profile_photo ?? r.place.photos?.[0] ?? null,
    // Only the literal "owner" grants the owner's controls and "editor" an
    // editor's; anything else reads as the narrowest, viewer (MESITA-6030, 6944).
    role: r.role === "superadmin" || r.role === "owner" || r.role === "editor" ? r.role : "viewer",
    connectStripe: r.can_sell === false,
    onboarded: r.onboarding?.ever_approved_line !== false,
    onboarding: {
      stripe_ready: r.onboarding?.stripe_ready ?? null,
      credit_account_signed: r.onboarding?.credit_account_signed ?? null,
      has_approved_line: r.onboarding?.has_approved_line ?? null,
      ever_approved_line: r.onboarding?.ever_approved_line ?? null,
    },
    creditDecision: r.credit_decision
      ? {
          lineId: r.credit_decision.line_id,
          decision: r.credit_decision.decision,
          usdCents: r.credit_decision.usd_cents ?? null,
          localCents: r.credit_decision.local_cents,
          currency: r.credit_decision.currency.toUpperCase(),
          note: r.credit_decision.note?.trim() ? r.credit_decision.note : null,
        }
      : null,
  };
}
