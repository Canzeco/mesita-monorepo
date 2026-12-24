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
  /** MESITA-7700: Mesita's global switches (the web's Capabilities). One the
   *  server did not send (an older server) reads as its default, so nothing
   *  changes until one is off. */
  capabilities: z
    .object({
      reservations: z.boolean().catch(true),
      payments: z.boolean().catch(true),
      premier: z.boolean().catch(true),
      card: z.boolean().catch(false),
      rewards: z.boolean().catch(false),
    })
    .catch({ reservations: true, payments: true, card: false, premier: true, rewards: false }),
  /** MESITA-7708: the places that have Rewards while Mesita's switch is off. */
  rewards_test_places: z.array(z.string()).nullish().catch(null),
  /** Present only when taking the caller's team invites failed (MESITA-6171); the rest is still true. */
  invite_error: z.string().nullish().catch(null),
});

export type BusinessIdentity = z.infer<typeof identitySchema>;

/** business-identity-get: also makes the account on a first Google sign-in
 *  and takes the caller's open team invites. */
export async function getIdentity(signal?: AbortSignal): Promise<BusinessIdentity> {
  const r = await callBusiness("business-identity-get", {}, identitySchema, { signal });
  // MESITA-7700 (the web's getIdentity): bids are part of Payments. With
  // Payments off the `bids` flag reads off here, so every reader hides them.
  return r.capabilities.payments ? r : { ...r, flags: { ...r.flags, bids: false } };
}

const placeSchema = z.object({
  place: z.object({
    id: z.string(),
    name: z.string().nullish().catch(null),
    profile_photo: z.string().nullish().catch(null),
    photos: z.array(z.string()).nullish().catch(null),
  }),
  role: z.string().nullish().catch(null),
  seat: z.string().nullish().catch(undefined),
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

type FramePlace = {
  id: string;
  name: string | null;
  photo: string | null;
  role: "owner" | "editor" | "viewer" | "superadmin";
  /** Your own seat on the place (MESITA-7696): Mesita staff answer
   *  `superadmin` as `role` even when they own it, so what is the owner's
   *  alone (Settings › Place) reads this. Null: staff with no seat. */
  seat: "owner" | "editor" | "viewer" | null;
  connectStripe: boolean;
  onboarded: boolean;
  /** The three Payments steps; each null when its read failed. */
  onboarding: { stripe_ready: boolean | null; credit_account_signed: boolean | null; has_approved_line: boolean | null; ever_approved_line: boolean | null };
  creditDecision: CreditDecision | null;
};

/** The newest credit line decision nobody who runs the place has read yet. */
export type CreditDecision = { lineId: string; decision: "approved" | "rejected"; usdCents: number | null; localCents: number; currency: string; note: string | null };

/** A role as the server sent it, narrowed: only the literal "owner" grants
 *  the owner's controls and "editor" an editor's; anything else reads as the
 *  narrowest, viewer (MESITA-6030, 6944). */
export const roleOf = (role: string | null | undefined): FramePlace["role"] => (role === "superadmin" || role === "owner" || role === "editor" ? role : "viewer");

/** business-place-get, read for the frame: whoever runs the place and Mesita
 *  staff; anyone else is a 404 (EdgeError). */
export async function getFramePlace(placeId: string, signal?: AbortSignal): Promise<FramePlace> {
  const r = await callBusiness("business-place-get", { place_id: placeId }, placeSchema, { signal });
  return {
    id: r.place.id,
    name: r.place.name ?? null,
    photo: r.place.profile_photo ?? r.place.photos?.[0] ?? null,
    role: roleOf(r.role),
    // An older server sends no seat: then the role says it, as before.
    seat: r.seat === "owner" || r.seat === "editor" || r.seat === "viewer" ? r.seat : r.seat === undefined && (r.role === "owner" || r.role === "editor" || r.role === "viewer") ? r.role : null,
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
