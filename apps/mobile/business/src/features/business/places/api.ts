import { z } from "zod";

import { EdgeError, callBusiness } from "@/lib/edge";

// Add a place and Claim (web-business lib/api/claim.ts): find, preview a
// Google listing, add it, and the three ways to prove it is yours.

const found = z.object({
  id: z.string().nullish().catch(null),
  google_place_id: z.string().nullish().catch(null),
  name: z.string().nullish().catch(null),
  address: z.string().nullish().catch(null),
  photo: z.string().nullish().catch(null),
  masked_phone: z.string().nullish().catch(null),
  phone_on_listing: z.boolean().catch(false),
  mine: z.enum(["owner", "expired", "pending"]).nullish().catch(null),
  claimed_by: z.string().nullish().catch(null),
});

export type FoundPlace = z.infer<typeof found>;
export type ClaimablePlace = FoundPlace & { id: string };

export async function findPlaces(input: { q?: string; placeId?: string; sessionToken?: string }, signal?: AbortSignal): Promise<FoundPlace[]> {
  const r = await callBusiness(
    "business-place-find",
    { q: input.q, place_id: input.placeId, sessionToken: input.sessionToken },
    z.object({ places: z.array(found).catch([]) }),
    { signal },
  );
  return r.places;
}

const preview = z.object({
  name: z.string().catch(""),
  address: z.string().nullish().catch(null),
  category: z.string().nullish().catch(null),
  rating: z.number().nullish().catch(null),
  reviewCount: z.number().nullish().catch(null),
  photoUrl: z.string().nullish().catch(null),
  photoAuthor: z.string().nullish().catch(null),
});
export type GooglePreview = z.infer<typeof preview>;

/** Google's preview of a listing Mesita doesn't hold: read once, never stored. */
export async function previewGooglePlace(googlePlaceId: string, signal?: AbortSignal): Promise<GooglePreview> {
  const r = await callBusiness("business-place-find", { preview_place_id: googlePlaceId }, z.object({ preview }), { signal });
  return r.preview;
}

/** Adds a Google listing to Mesita (get-or-create); the id to claim. Asked
 *  again with the same id, it says whether the place is still `building`,
 *  its first build, about two minutes (MESITA-6926). */
export async function createPlace(googlePlaceId: string): Promise<{ placeId: string; created: boolean; building: boolean }> {
  const r = await callBusiness(
    "business-place-create",
    { googlePlaceId },
    z.object({
      created: z.boolean().catch(false),
      building: z.boolean().nullish().catch(null),
      place: z.object({ id: z.string(), state: z.string().nullish().catch(null) }),
    }),
  );
  const building = r.place.state ? r.place.state === "building" : r.building === true;
  return { placeId: r.place.id, created: r.created, building };
}

// ── Add and claim's tier step (MESITA-6478, web-business getAddTiers /
// startPaidAdd / getPaidAdd). Every amount is
// the server's.

export type AddTiers = { totalCents: number; noRefund: { en: string; es: string } | null; flowId: string | null };

/** What adding costs: null while adding is free. Read off the price, never
 *  off how many options came: a paid add must not read as a free one. */
export async function getAddTiers(): Promise<AddTiers | null> {
  const r = await callBusiness(
    "business-place-create",
    { action: "pricing" },
    z.object({
      tiers: z.boolean().catch(false),
      price_cents: z.number().int().positive().nullish().catch(null),
      no_refund: z.object({ en: z.string(), es: z.string() }).nullish().catch(null),
      flow_id: z.string().nullish().catch(null),
    }),
  );
  if (!r.tiers || !r.price_cents) return null;
  return { totalCents: r.price_cents, noRefund: r.no_refund ?? null, flowId: r.flow_id ?? null };
}

export type PaidAddStart = { kind: "checkout"; url: string; rowId: string } | { kind: "exists"; placeId: string; building: boolean } | { kind: "free" };

/** Opens the add's Stripe Checkout; `free_mode` answers `free` (the free create serves). */
export async function startPaidAdd(input: { googlePlaceId: string; name: string | null; returnUrl: string; flowId: string | null; partnerCode: string | null }): Promise<PaidAddStart> {
  try {
    const r = await callBusiness(
      "business-place-create",
      {
        action: "start",
        google_place_id: input.googlePlaceId,
        return_url: input.returnUrl,
        ...(input.partnerCode ? { partner_code: input.partnerCode } : {}),
        ...(input.name ? { name: input.name } : {}),
        ...(input.flowId ? { flow_id: input.flowId } : {}),
      },
      z.object({ exists: z.boolean().optional(), place: z.object({ id: z.string(), building: z.boolean().nullish().catch(null) }).nullish(), url: z.string().optional(), row_id: z.string().optional() }),
      { mutation: true },
    );
    if (r.exists === true && r.place) return { kind: "exists", placeId: r.place.id, building: r.place.building === true };
    if (r.url?.startsWith("https://") && r.row_id) return { kind: "checkout", url: r.url, rowId: r.row_id };
    throw new Error("The payment didn't start.");
  } catch (err) {
    if (err instanceof EdgeError && err.code === "free_mode") return { kind: "free" };
    throw err;
  }
}

export type PaidAddStatus = "open" | "paid" | "creating" | "created" | "refund_pending" | "refunded" | "expired" | "disputed";

/** One paid add's status, moved along; `cancel`: the sheet closed unfinished. */
export async function getPaidAdd(rowId: string, cancel = false): Promise<{ status: PaidAddStatus; placeId: string | null; building: boolean }> {
  const r = await callBusiness(
    "business-place-create",
    { action: "status", row_id: rowId, ...(cancel ? { cancel: true } : {}) },
    z.object({
      status: z.enum(["open", "paid", "creating", "created", "refund_pending", "refunded", "expired", "disputed"]).catch("open"),
      place: z.object({ id: z.string(), building: z.boolean().nullish().catch(null) }).nullish().catch(null),
    }),
  );
  // `building`: the place exists and its first build runs (MESITA-6926).
  return { status: r.status, placeId: r.place?.id ?? null, building: r.place?.building === true };
}

/** `asked` (MESITA-7447): the place has an owner, who was asked to let them in. */
export type ClaimOutcome = "asked" | "verified" | "pending" | "already_pending" | "already_owner" | "needs_details";

export async function requestVerification(input: {
  placeId: string;
  name: string;
  role: string;
  contact: string;
  note: string;
  /** The Upgrade's flow (MESITA-6467), when Upgrade started this claim. */
  flowId?: string | null;
}): Promise<ClaimOutcome> {
  const r = await callBusiness(
    "business-verification-request",
    {
      place_id: input.placeId,
      name: input.name,
      role: input.role,
      contact: input.contact,
      note: input.note,
      ...(input.flowId ? { flow_id: input.flowId } : {}),
    },
    z.object({ outcome: z.enum(["verified", "pending", "already_pending", "already_owner", "needs_details"]) }),
  );
  return r.outcome;
}

/** A call to the listing's phone says a 6-digit code; `test`: calls are off and the code is 123456. */
export async function callPlaceCode(placeId: string, flowId?: string | null, join = false): Promise<{ outcome: "calling" | "already_owner" | "asked"; test: boolean }> {
  const r = await callBusiness(
    "business-place-code-call",
    { place_id: placeId, ...(flowId ? { flow_id: flowId } : {}), ...(join ? { join } : {}) },
    z.object({ outcome: z.enum(["calling", "already_owner", "asked"]), test: z.boolean().nullish().catch(null) }),
  );
  return { outcome: r.outcome, test: r.test === true };
}

export async function checkPlaceCode(placeId: string, code: string): Promise<"verified" | "asked"> {
  const r = await callBusiness("business-place-code-check", { place_id: placeId, code }, z.object({ outcome: z.enum(["verified", "asked"]) }));
  return r.outcome;
}

// ── Places (web-business lib/api/my-places.ts, MESITA-7554): the places you
// own, who asks to join them, what is offered to you, and Transfer and Remove.

const credit = z.object({ owed_cents: z.number().catch(0), currency: z.string().nullish().catch(null), blocked: z.boolean().catch(false) });
const ownedPlace = z.object({
  place_id: z.string(),
  name: z.string().nullish().catch(null),
  photo: z.string().nullish().catch(null),
  sells: z.boolean().nullish().catch(null),
  // `commerce` (MESITA-7658): the status of the Commerce account that must end,
  // or be paid, before the place leaves; null when nothing of it is in the way.
  reported: z.object({ signal: z.enum(["closed", "credits"]).catch("closed"), since: z.string() }).nullish().catch(null),
  closing: z.object({ since: z.string(), owed_cents: z.number().catch(0), currency: z.string().nullish().catch(null), commerce: z.string().nullish().catch(null) }).nullish().catch(null),
  move: z.object({ email: z.string(), offered_at: z.string(), opens_at: z.string().nullish().catch(null), ends_at: z.string().nullish().catch(null) }).nullish().catch(null),
  credit: credit.nullish().catch(null),
});
const joinRequest = z.object({
  id: z.string(),
  email: z.string().nullish().catch(null),
  method: z.enum(["phone_code", "review"]).catch("review"),
  place_id: z.string(),
  place: z.string().nullish().catch(null),
  created_at: z.string(),
});
const placeOffer = z.object({
  place_id: z.string(),
  name: z.string().nullish().catch(null),
  photo: z.string().nullish().catch(null),
  from: z.string().nullish().catch(null),
  offered_at: z.string(),
  opens_at: z.string().nullish().catch(null),
  ends_at: z.string().nullish().catch(null),
  owed_cents: z.number().nullish().catch(null),
  currency: z.string().nullish().catch(null),
});

export type OwnedPlace = z.infer<typeof ownedPlace>;
export type JoinRequest = z.infer<typeof joinRequest>;
export type PlaceOffer = z.infer<typeof placeOffer>;
export type MyPlaces = { places: OwnedPlace[]; requests: JoinRequest[]; offers: PlaceOffer[] };

/** business-my-places-get: the places you own, who asks to join them, and
 *  what another person offered you. */
export async function getMyPlaces(signal?: AbortSignal): Promise<MyPlaces> {
  const r = await callBusiness(
    "business-my-places-get",
    {},
    z.object({ places: z.array(ownedPlace).catch([]), requests: z.array(joinRequest).catch([]), offers: z.array(placeOffer).catch([]) }),
    { signal },
  );
  return { places: r.places, requests: r.requests, offers: r.offers };
}

/** Someone who proved they work at one of your places: let in with a role, or turned down. */
export async function decideJoinRequest(requestId: string, role: "editor" | "viewer" | null): Promise<void> {
  await callBusiness(
    "business-join-request-decide",
    role ? { request_id: requestId, action: "accept", role } : { request_id: requestId, action: "decline" },
    z.unknown(),
    { mutation: true },
  );
}

export type MoveChange = { action: "offer"; email: string } | { action: "cancel" | "decline" } | { action: "accept"; owed_cents?: number; currency?: string };

/** One place to another person (MESITA-7469, MESITA-7477): its owner offers
 *  it to an email, who accepts from 24 hours later, or declines. Answers
 *  whether the offer's email went (null: not said). A refusal throws an
 *  EdgeError; `changed` carries `owed_cents` and `currency` in its body. */
export async function transferPlace(placeId: string, change: MoveChange): Promise<{ emailSent: boolean | null }> {
  const r = await callBusiness("business-place-transfer", { place_id: placeId, ...change }, z.object({ email_sent: z.boolean().nullish().catch(null) }), { mutation: true });
  return { emailSent: r.email_sent ?? null };
}

/** Answers "guests reported your place": it is open (MESITA-7658). */
export async function answerPlaceOpen(placeId: string): Promise<void> {
  await callBusiness("business-place-signal-answer", { place_id: placeId }, z.object({ ok: z.literal(true) }).passthrough(), { mutation: true });
}

/** Takes a place out, or stops taking it out. `closing`: guests hold credit. */
export async function removePlace(placeId: string, action: "close" | "cancel"): Promise<"removed" | "closing" | "open"> {
  const r = await callBusiness("business-place-remove", { place_id: placeId, action }, z.object({ outcome: z.enum(["removed", "closing", "open"]) }), { mutation: true });
  return r.outcome;
}

const joinInvite = z.object({
  state: z.enum(["joined", "other_account", "ended"]).catch("ended"),
  place_id: z.string(),
  place_name: z.string().nullish().catch(null),
  role: z.enum(["editor", "viewer"]).catch("editor"),
  email: z.string().nullish().catch(null),
});
export type JoinInvite = z.infer<typeof joinInvite>;

/** A team invite's link (MESITA-6944): joined, for another account, or ended. */
export async function getJoinInvite(inviteId: string, signal?: AbortSignal): Promise<JoinInvite> {
  return callBusiness("business-invite-get", { invite_id: inviteId }, joinInvite, { signal });
}
