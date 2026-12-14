"use server";

// The Business app's server actions over its own Edge Functions
// (MESITA-3103). Each returns the Result shape the screens branch on; the
// server decides who may see or change a place, never these wrappers.

import { efInvoke } from "@/lib/supabase-ef";
import { type TeamNotifications, readTeamNotifications } from "@/lib/team-notifications";
import type { RefillOrigin } from "@/lib/premier-origin";
import { CURRENCY_MISSING, namesCurrency } from "@/lib/monitor";
import { EN_T } from "@/i18n/english";
import { getConsoleLanguage } from "@/i18n/server";
import type { ConsoleLanguage } from "@/i18n/languages";
import type { MonitorPeriod } from "@/lib/monitor-period";
import type { CustomerCursor, CustomersPage, MonitorCursor, MonitorFilter, MonitorKind, MonitorPage, PayoutsAnswer } from "@/lib/monitor";

import { type CreditLineCatalog, type CreditLineView, readCreditLineCatalog, readCreditLines } from "@/lib/credit-lines";
import { type AnswerValue, readCreditQuestionnaire } from "@/lib/credit-questionnaire";
import { placeOnboarded, readOnboarding } from "@/lib/onboarding";
import { type Ledger, readLedger } from "@/lib/payments-ledger";
import type { SeatRole } from "@/lib/roles";

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string | null };

function fail(r: { error: string; code: string | null }): { ok: false; error: string; code: string | null } {
  return { ok: false, error: r.error, code: r.code };
}

// ── Identity ────────────────────────────────────────────────────────────

export type MyPlaceState = "owner" | "expired" | "pending" | "rejected";

export type MyPlace = {
  place_id: string;
  name: string | null;
  photo: string | null;
  state: MyPlaceState;
  /** owner | editor | viewer on a place you run (MESITA-3120, MESITA-6944); null for a request. */
  role: SeatRole | null;
  method: string | null;
  expires_at: string | null;
  decision_note: string | null;
  /** MESITA-5865: the Manage gate (placeOnboarded) from the server's
   *  `onboarding.ever_approved_line`, so the menu knows Onboard from Offers
   *  and Credit from the first frame. A failed or missing read is true. */
  onboarded: boolean;
};

export type Identity = {
  email: string | null;
  phone: string | null;
  isSuperAdmin: boolean;
  places: MyPlace[];
  /** MESITA-5537: every feature flag's state, the server's answer on each
   *  read. A flag the server did not send (an older server, a failed read)
   *  is absent, and absent reads as off: the client never decides. */
  flags: Record<string, boolean>;
  /** Present only when taking the caller's team invites failed (MESITA-6171); the rest is still true. */
  inviteError: string | null;
};

/** The flags as sent: only a real boolean true is on. */
function readFlags(v: unknown): Record<string, boolean> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([name, on]) => [name, on === true]));
}

export async function getIdentity(): Promise<Result<Identity>> {
  const r = await efInvoke<Omit<Identity, "places" | "inviteError"> & { ok: true; invite_error?: unknown; places?: Array<Omit<MyPlace, "onboarded"> & { onboarding?: unknown }> }>(
    "business-identity-get",
    {},
  );
  if (!r.ok) return fail(r);
  const { email, phone, isSuperAdmin } = r.data;
  const inviteError = typeof r.data.invite_error === "string" ? r.data.invite_error : null;
  const places = (r.data.places ?? []).map(({ onboarding, ...p }) => ({ ...p, onboarded: placeOnboarded(readOnboarding(onboarding)) }));
  return { ok: true, data: { email, phone, isSuperAdmin, places, flags: readFlags(r.data.flags), inviteError } };
}

// ── Claim ───────────────────────────────────────────────────────────────

/** A search row (MESITA-3112): a Mesita place (`id`) or a Google listing
 *  Mesita doesn't hold yet (`google_place_id`, "Add and claim"). */
export type FoundPlace = {
  id: string | null;
  google_place_id: string | null;
  name: string | null;
  address: string | null;
  photo: string | null;
  masked_phone: string | null;
  phone_on_listing: boolean;
  mine: "owner" | "expired" | "pending" | null;
  /** Someone else holds the owner seat: their email, masked (`p•••@canzeco.com`, MESITA-3155). */
  claimed_by?: string | null;
};

/** A Mesita place, the only kind the claim form takes. */
export type ClaimablePlace = FoundPlace & { id: string };

export async function findPlaces(input: { q?: string; placeId?: string; sessionToken?: string }): Promise<Result<FoundPlace[]>> {
  const r = await efInvoke<{ places: FoundPlace[] }>("business-place-find", {
    q: input.q,
    place_id: input.placeId,
    sessionToken: input.sessionToken,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.places ?? [] };
}

/** Google's preview of a listing Mesita doesn't hold (MESITA-3138): read
 *  once when the Add dialog opens, never stored. `photoUrl` is Google's own
 *  short-lived link; `photoAuthor` is the credit Google requires. */
export type GooglePreview = {
  name: string;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  photoAuthor: string | null;
  mapsUrl: string | null;
};

export async function previewGooglePlace(googlePlaceId: string): Promise<Result<GooglePreview>> {
  const r = await efInvoke<{ preview: GooglePreview }>("business-place-find", { preview_place_id: googlePlaceId });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.preview };
}

/** Adds a Google listing to Mesita (get-or-create); the id to claim. Asked
 *  again with the same id, it answers whether the place is still building. */
export async function createPlace(googlePlaceId: string): Promise<Result<{ placeId: string; created: boolean; building: boolean }>> {
  const r = await efInvoke<{ created: boolean; building?: boolean; place: { id: string; state?: string } }>("business-place-create", { googlePlaceId });
  if (!r.ok) return fail(r);
  // `building`: its first build is running, about two minutes (MESITA-6926).
  const building = r.data.place.state === "building" || (r.data.place.state === undefined && r.data.building === true);
  return { ok: true, data: { placeId: r.data.place.id, created: r.data.created === true, building } };
}

// ── Add and claim's tier step (MESITA-6478) ─────────────────────────────────
// "Add place" (US$20) / "Add place with Premier" (US$200) before payment (MESITA-6697, MESITA-6759), the same
// paid add as the phone's consumer door (business-place-create's `action`s).
// Every amount is the server's; nothing here computes money.

export type AddTierOption = {
  plan: 0 | 1 | 2;
  total_cents: number;
  recommended: boolean;
  /** Pro and Max: the yearly price and the day it renews (YYYY-MM-DD, UTC). */
  renewal: { cents: number; on: string } | null;
};

export type AddTiers = { options: AddTierOption[]; noRefund: { en: string; es: string } | null; flowId: string | null };

/** The tier step's read: null while the flag is off or adding is free (Add
 *  and claim adds for free, as before). */
export async function getAddTiers(): Promise<Result<AddTiers | null>> {
  const r = await efInvoke<{ tiers?: unknown; options?: unknown; no_refund?: unknown; flow_id?: unknown }>("business-place-create", { action: "pricing" });
  if (!r.ok) return fail(r);
  if (r.data.tiers !== true || !Array.isArray(r.data.options)) return { ok: true, data: null };
  const options: AddTierOption[] = [];
  for (const raw of r.data.options as Array<Record<string, unknown>>) {
    const plan = raw.plan;
    if ((plan !== 0 && plan !== 1 && plan !== 2) || typeof raw.total_cents !== "number") return { ok: true, data: null };
    options.push({
      plan,
      total_cents: raw.total_cents,
      recommended: raw.recommended === true,
      renewal:
        raw.renews === true && typeof raw.renewal_cents === "number" && typeof raw.renews_on === "string"
          ? { cents: raw.renewal_cents, on: raw.renews_on }
          : null,
    });
  }
  // MESITA-6697: two options, "Add place" and "Add place with Premier".
  if (options.length !== 2) return { ok: true, data: null };
  options.sort((a, b) => a.plan - b.plan);
  const nr = r.data.no_refund as { en?: unknown; es?: unknown } | null | undefined;
  const noRefund = nr && typeof nr.en === "string" && typeof nr.es === "string" ? { en: nr.en, es: nr.es } : null;
  return { ok: true, data: { options, noRefund, flowId: typeof r.data.flow_id === "string" ? r.data.flow_id : null } };
}

export type AddCodeAnswer =
  | { kind: "ok"; code: string; percent: number; prices: Record<number, number> }
  /** The code is refused, with the server's sentence in both languages. */
  | { kind: "refused"; message: { en: string; es: string } | null; error: string }
  | { kind: "off" };

/** The referral code on the paid add (MESITA-6759): business-partner-code-check
 *  with no place yet, so nothing is saved. `prices`: each list amount's charge
 *  with the code, the server's figures. */
export async function checkAddCode(code: string, listCents: readonly number[]): Promise<AddCodeAnswer> {
  const r = await efInvoke<{ partner_code?: string; discount_percent?: number; prices?: Array<{ list_cents?: unknown; charge_cents?: unknown }> }>(
    "business-partner-code-check",
    { code, list_cents: listCents },
  );
  if (!r.ok) return r.code === "not_available" ? { kind: "off" } : { kind: "refused", message: codeSentence(r.data), error: r.error };
  const prices: Record<number, number> = {};
  for (const p of r.data.prices ?? []) if (typeof p.list_cents === "number" && typeof p.charge_cents === "number") prices[p.list_cents] = p.charge_cents;
  const { partner_code: stored, discount_percent: percent } = r.data;
  if (typeof stored !== "string" || typeof percent !== "number" || !listCents.every((c) => prices[c] !== undefined)) {
    return { kind: "refused", message: null, error: "The code could not be checked" };
  }
  return { kind: "ok", code: stored, percent, prices };
}

function codeSentence(data: unknown): { en: string; es: string } | null {
  const m = (data as { message?: { en?: unknown; es?: unknown } } | null)?.message;
  return m && typeof m.en === "string" && typeof m.es === "string" ? { en: m.en, es: m.es } : null;
}

/** Whether referral codes are on (genesis_partners); a failed read says no. */
export async function addCodesOn(): Promise<boolean> {
  const r = await efInvoke<{ on?: boolean }>("business-partner-code-check", { probe: true });
  return r.ok && r.data.on === true;
}

export type PaidAddStart =
  | { kind: "checkout"; url: string; rowId: string }
  | { kind: "exists"; placeId: string; building: boolean }
  | { kind: "free" };

/** Opens the add's Stripe Checkout (Standard: one payment; Pro or Max: one
 *  subscription Checkout, $10 + the first year). `returnUrl`: this page;
 *  Stripe appends ?place_create=<row>[&cancel=1]. */
export async function startPaidAdd(input: {
  googlePlaceId: string;
  name: string | null;
  plan: 0 | 1 | 2;
  returnUrl: string;
  flowId: string | null;
  /** The checked referral code; the start checks it again. */
  partnerCode: string | null;
}): Promise<Result<PaidAddStart>> {
  const r = await efInvoke<{ exists?: boolean; place?: { id?: string; building?: boolean } | null; url?: unknown; row_id?: unknown }>("business-place-create", {
    action: "start",
    google_place_id: input.googlePlaceId,
    plan: input.plan,
    return_url: input.returnUrl,
    ...(input.partnerCode ? { partner_code: input.partnerCode } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(input.flowId ? { flow_id: input.flowId } : {}),
  });
  if (!r.ok) {
    if (r.code === "free_mode") return { ok: true, data: { kind: "free" } };
    return fail(r);
  }
  if (r.data.exists === true && typeof r.data.place?.id === "string") {
    return { ok: true, data: { kind: "exists", placeId: r.data.place.id, building: r.data.place.building === true } };
  }
  if (typeof r.data.url === "string" && r.data.url.startsWith("https://") && typeof r.data.row_id === "string") {
    return { ok: true, data: { kind: "checkout", url: r.data.url, rowId: r.data.row_id } };
  }
  return { ok: false, error: "The payment didn't start.", code: null };
}

export type PaidAddStatus = "open" | "paid" | "creating" | "created" | "refund_pending" | "refunded" | "expired" | "disputed";

/** One paid add's status, moved along; `cancel`: Checkout's cancel return. */
export async function getPaidAdd(rowId: string, cancel = false): Promise<Result<{ status: PaidAddStatus; placeId: string | null; building: boolean; name: string | null }>> {
  const r = await efInvoke<{ status?: unknown; place?: { id?: unknown; building?: unknown } | null; name?: unknown }>("business-place-create", {
    action: "status",
    row_id: rowId,
    ...(cancel ? { cancel: true } : {}),
  });
  if (!r.ok) return fail(r);
  const status = typeof r.data.status === "string" ? (r.data.status as PaidAddStatus) : "open";
  const placeId = typeof r.data.place?.id === "string" ? r.data.place.id : null;
  // `building`: the place exists and its first build runs (MESITA-6926).
  const building = r.data.place?.building === true;
  return { ok: true, data: { status, placeId, building, name: typeof r.data.name === "string" ? r.data.name : null } };
}

export type ClaimOutcome = "verified" | "pending" | "already_pending" | "already_owner" | "needs_details";

export async function requestVerification(input: {
  placeId: string;
  name?: string;
  role?: string;
  contact?: string;
  note?: string;
  /** The Upgrade's flow (MESITA-6467), when Upgrade started this claim. */
  flowId?: string | null;
}): Promise<Result<ClaimOutcome>> {
  const r = await efInvoke<{ outcome: ClaimOutcome }>("business-verification-request", {
    place_id: input.placeId,
    name: input.name,
    role: input.role,
    contact: input.contact,
    note: input.note,
    ...(input.flowId ? { flow_id: input.flowId } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.outcome };
}

/** The claim call (MESITA-3127): a call to the place's listing phone says a 6-digit code. */
/** `test`: calls are off (MESITA-3148) and the code is 123456. */
export async function callPlaceCode(
  placeId: string,
  flowId?: string | null,
): Promise<Result<{ outcome: "calling" | "already_owner"; maskedPhone: string | null; minutes: number; test: boolean }>> {
  const r = await efInvoke<{ outcome: "calling" | "already_owner"; masked_phone?: string | null; minutes?: number; test?: boolean }>(
    "business-place-code-call",
    { place_id: placeId, ...(flowId ? { flow_id: flowId } : {}) },
  );
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: { outcome: r.data.outcome, maskedPhone: r.data.masked_phone ?? null, minutes: r.data.minutes ?? 10, test: r.data.test === true },
  };
}

/** The code the call said. `tries_left` comes back on a wrong code. */
export async function checkPlaceCode(placeId: string, code: string): Promise<Result<"verified">> {
  const r = await efInvoke<{ outcome: "verified" }>("business-place-code-check", { place_id: placeId, code });
  if (!r.ok) return fail(r);
  return { ok: true, data: "verified" };
}

export async function leavePlace(placeId: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-place-leave", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

/** One of the caller's own phone notification switches for this place
 *  (MESITA-6552, General › Notifications). Every switch comes back. */
export async function setTeamNotifications(
  placeId: string,
  switches: Partial<TeamNotifications>,
): Promise<Result<TeamNotifications>> {
  const r = await efInvoke<{ notifications?: unknown }>("business-notifications-set", { place_id: placeId, switches });
  if (!r.ok) return fail(r);
  const read = readTeamNotifications(r.data.notifications);
  return read ? { ok: true, data: read } : { ok: false, error: "The answer named no switches" };
}

// ── Team (MESITA-3120, MESITA-6944: one owner, editors, viewers; per place) ─

export type TeamMember = {
  id: string;
  name: string | null;
  email: string | null;
  role: SeatRole;
  live: boolean;
  expires_at: string;
  me: boolean;
};

export type InviteRole = "editor" | "viewer";

export type TeamInvite = { id: string; email: string; role: InviteRole; created_at: string };

export type Team = { role: SeatRole | "superadmin"; members: TeamMember[]; invites: TeamInvite[] };

export async function getTeam(placeId: string): Promise<Result<Team>> {
  const r = await efInvoke<Team & { ok: true }>("business-team-get", { place_id: placeId });
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: {
      role: r.data.role,
      members: r.data.members ?? [],
      // An older server sends no role: its invites were all editors.
      invites: (r.data.invites ?? []).map((i) => ({ ...i, role: i.role === "viewer" ? "viewer" : "editor" })),
    },
  };
}

/** Invites one email as an editor or a viewer; Mesita emails them a join link.
 *  `resend` ends this email's open invite first (a new 14 days, a new email). */
export async function inviteMember(
  placeId: string,
  email: string,
  role: InviteRole,
  resend = false,
): Promise<Result<{ invite: TeamInvite; emailed: "sent" | "skipped" | "failed" | null }>> {
  const r = await efInvoke<{ invite: TeamInvite; emailed?: "sent" | "skipped" | "failed" }>("business-editor-invite", {
    place_id: placeId,
    email,
    role,
    ...(resend ? { resend: true } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { invite: r.data.invite, emailed: r.data.emailed ?? null } };
}

/** The owner makes a member an editor or a viewer (MESITA-6944). */
export async function setMemberRole(placeId: string, managerId: string, role: InviteRole): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-member-role-set", { place_id: placeId, manager_id: managerId, role });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

/** What a join link shows its signed-in reader (MESITA-6944). */
export type JoinInvite = {
  state: "joined" | "other_account" | "ended";
  place_id: string;
  place_name: string | null;
  role: InviteRole;
  email: string | null;
};

export async function getJoinInvite(inviteId: string): Promise<Result<JoinInvite>> {
  const r = await efInvoke<JoinInvite & { ok: true }>("business-invite-get", { invite_id: inviteId });
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: {
      state: r.data.state,
      place_id: r.data.place_id,
      place_name: r.data.place_name ?? null,
      role: r.data.role === "viewer" ? "viewer" : "editor",
      email: r.data.email ?? null,
    },
  };
}

export async function removeMember(placeId: string, target: { managerId?: string; inviteId?: string }): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-member-remove", {
    place_id: placeId,
    manager_id: target.managerId,
    invite_id: target.inviteId,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

export async function transferOwner(placeId: string, managerId: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-owner-transfer", { place_id: placeId, manager_id: managerId });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

// ── Waiter phones (MESITA-6780: only a paired phone scans guests and charges) ─

export type WaiterPhone = { id: string; label: string; paired_at: string; last_seen_at: string | null };

export type WaiterPhones = { canManage: boolean; phones: WaiterPhone[] };

/** The place's paired waiter phones; any member reads, owner and staff manage. */
export async function listWaiterPhones(placeId: string): Promise<Result<WaiterPhones>> {
  const r = await efInvoke<{ can_manage?: boolean; phones?: WaiterPhone[] }>("business-waiter-phones-list", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: { canManage: r.data.can_manage === true, phones: r.data.phones ?? [] } };
}

/** A one-phone pairing link, good 15 minutes (owner and staff; 409 too_many). */
export async function startWaiterPairing(placeId: string): Promise<Result<{ pairUrl: string; expiresAt: string }>> {
  const r = await efInvoke<{ pair_url: string; expires_at: string }>("business-waiter-pair-start", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: { pairUrl: r.data.pair_url, expiresAt: r.data.expires_at } };
}

/** Unpairs a waiter phone, which is signed out at once. */
export async function removeWaiterPhone(placeId: string, phoneId: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-waiter-phone-remove", { place_id: placeId, phone_id: phoneId });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

// ── Premier ─────────────────────────────────────────────────────────────

/** One run of guest Upgrade days, running or queued (MESITA-5423: a place
 *  never buys a plan; guests upgrade it, or Mesita gives it days). */
export type PremierUpgrade = { tier: number; starts_at: string; ends_at: string; origin: RefillOrigin };

/** One plan as the server would sell it now (MESITA-5733): its kind, the
 *  amount in the smallest unit of `currency`, and the end date after buying.
 *  `available` false carries the refusal `code` ("owner_only" for an editor). */
export type PremierPack = {
  tier: 1 | 2;
  days: number;
  price_cents: number;
  currency: string;
  kind?: "new" | "upgrade" | "renew";
  ends_at?: string;
  available: boolean;
  code?: string;
  /** With partner codes on (MESITA-5763): what this plan costs with a valid
   *  partner code, the server's amount, in the same unit. */
  with_code_cents?: number;
};

/** A place's saved partner code (business-premier-get, MESITA-6554): the
 *  code, and its check now for this owner (ok, or why it no longer works). */
export type SavedPartnerCode = {
  code: string;
  status: "ok" | "not_found" | "expired" | "own_code";
  discount_percent?: number;
};

/** What became of the Checkout the owner just came back from. */
export type PremierPurchase = { status: string; line: string; tier: number; ends_at: string | null };

/** The owner's shop, present only with genesis_premier_plans on (MESITA-5749). */
export type PremierShop = {
  /** The plan running now and the end of its days, renewals counted; null for none. */
  plan: { tier: 1 | 2; ends_at: string } | null;
  packs: PremierPack[];
  /** The configured no-refunds line. */
  no_refund: { en: string; es: string } | null;
  /** genesis_partners is on: the page shows the Partner code field (MESITA-5763). */
  partner_codes: boolean;
  /** The place's saved partner code with its check now (MESITA-6554): the
   *  starts apply it by themselves while it is ok. Null for none. */
  saved_code: SavedPartnerCode | null;
  /** With `session_id` only: that purchase, or null when it is not the caller's. */
  purchase?: PremierPurchase | null;
};

/** The place's Premier (business-premier-get): the level, the Upgrade days
 *  and the ad counts; `shop` only while genesis_premier_plans is on. */
export type PlacePremier = {
  role: SeatRole | "superadmin";
  /** The level guests see now: 0 none, 1 Pro, 2 Max. */
  level: number;
  /** Running and queued Upgrade days, in run order. */
  upgrades: PremierUpgrade[];
  /** How often an ad slot showed this place, and how often a guest opened it (MESITA-4460). */
  ads: { impressions: number; taps: number };
  /** Pro and Max as a guest buys them in the Mesita app (MESITA-6246), shown
   *  read-only: a place is never billed. */
  catalog: PremierCatalogLine[];
  shop: PremierShop | null;
  /** premier_subscriptions is on (MESITA-6473): the page shows the
   *  subscription and its Subscribe buttons instead of the packs. */
  subscriptions: boolean;
  /** The place's live subscription; null for none (or the flag off). */
  subscription: PremierSubscription | null;
};

/** The place's yearly Premier subscription as its owner sees it
 *  (business-premier-get, MESITA-6473). Every field is the server's. */
export type PremierSubscription = {
  id: string;
  tier: 1 | 2;
  status: "active" | "past_due";
  /** Renewal on. */
  renews: boolean;
  /** The renewal date, or the last day when renewal is off. */
  period_end: string | null;
  price_cents: number;
  currency: string;
  payer: "you" | "guest";
  can_toggle: boolean;
  can_turn_on: boolean;
  upgrade: "available" | "past_due" | null;
};

export type PremierCatalogLine = { tier: 1 | 2; days: number; price_cents: number; currency: string };

type PremierRead = Omit<PlacePremier, "shop" | "catalog" | "subscriptions" | "subscription"> & {
  subscriptions?: boolean;
  subscription?: PremierSubscription | null;
  catalog?: PremierCatalogLine[];
  plans?: boolean;
  plan?: PremierShop["plan"];
  packs?: PremierPack[];
  no_refund?: PremierShop["no_refund"];
  partner_codes?: boolean;
  saved_code?: SavedPartnerCode | null;
  purchase?: PremierPurchase | null;
};

/** `sessionId` is Checkout's return (`?refill=`): the read then settles and
 *  answers that purchase. */
export async function getPremier(placeId: string, sessionId?: string | null): Promise<Result<PlacePremier>> {
  const r = await efInvoke<PremierRead>("business-premier-get", {
    place_id: placeId,
    ...(sessionId ? { session_id: sessionId } : {}),
  });
  if (!r.ok) return fail(r);
  const d = r.data;
  const shop: PremierShop | null = d.plans === true
    ? {
      plan: d.plan ?? null,
      packs: Array.isArray(d.packs) ? d.packs : [],
      no_refund: d.no_refund ?? null,
      partner_codes: d.partner_codes === true,
      saved_code: d.partner_codes === true && d.saved_code && typeof d.saved_code.code === "string" ? d.saved_code : null,
      ...("purchase" in d ? { purchase: d.purchase ?? null } : {}),
    }
    : null;
  return {
    ok: true,
    data: {
      role: d.role,
      level: typeof d.level === "number" ? d.level : 0,
      upgrades: Array.isArray(d.upgrades) ? d.upgrades : [],
      ads: { impressions: Number(d.ads?.impressions) || 0, taps: Number(d.ads?.taps) || 0 },
      catalog: Array.isArray(d.catalog) ? d.catalog.filter((c) => (c.tier === 1 || c.tier === 2) && c.price_cents > 0) : [],
      shop,
      subscriptions: d.subscriptions === true,
      subscription: d.subscriptions === true && d.subscription ? d.subscription : null,
    },
  };
}

/** A typed partner code, checked for this place (business-partner-code-check,
 *  MESITA-5716): ok with the code as stored, or a failure whose `code` is
 *  not_found | expired | own_code | limit and whose `error` is the sentence
 *  to print ("This code doesn't exist", …). MESITA-6554: a code that checks
 *  ok is saved for the place (`saved` says whether keeping it worked). */
export async function checkPartnerCode(
  placeId: string,
  code: string,
): Promise<Result<{ code: string; discountPercent: number; saved: boolean }>> {
  const r = await efInvoke<{ partner_code?: string; discount_percent?: number; saved?: boolean }>("business-partner-code-check", {
    code,
    place_id: placeId,
    save: true,
  });
  if (!r.ok) return fail(r);
  const { partner_code: stored, discount_percent: percent } = r.data;
  if (typeof stored !== "string" || typeof percent !== "number") {
    return { ok: false, error: "The code could not be checked", code: "code_unreadable" };
  }
  return { ok: true, data: { code: stored, discountPercent: percent, saved: r.data.saved === true } };
}

/** Removes the place's saved partner code (business-partner-code-check with
 *  `remove`, MESITA-6554): future checkouts are at the list price; nothing
 *  already paid changes. */
export async function removeSavedPartnerCode(placeId: string): Promise<Result<{ removed: true }>> {
  const r = await efInvoke<{ removed?: boolean }>("business-partner-code-check", { place_id: placeId, remove: true });
  if (!r.ok) return fail(r);
  return { ok: true, data: { removed: true } };
}

/** The owner buys, upgrades or renews the plan (business-premier-start,
 *  MESITA-5733): the server names the purchase and its amount and answers
 *  the Stripe Checkout url. `returnUrl` is this place's Premier page. An
 *  editor is refused 403 owner_only. `partnerCode` (MESITA-5763) is checked
 *  again there; a refused code opens no Checkout. */
export async function startPremier(
  placeId: string,
  tier: 1 | 2,
  returnUrl: string,
  partnerCode?: string | null,
  /** The upgrade flow a verified claim carried here (MESITA-6467). */
  flowId?: string | null,
): Promise<Result<{ url: string }>> {
  // A refusal the place cannot take (HTTP 200, ok false) is a failure too.
  const r = await efInvoke<{ url?: string }>("business-premier-start", {
    place_id: placeId,
    tier,
    return_url: returnUrl,
    ...(partnerCode ? { partner_code: partnerCode } : {}),
    ...(flowId ? { flow_id: flowId } : {}),
  });
  if (!r.ok) return fail(r);
  if (typeof r.data.url !== "string") return { ok: false, error: "The purchase didn't start.", code: null };
  return { ok: true, data: { url: r.data.url } };
}

/** The renewal toggle (business-premier-renewal, MESITA-6468; the card is
 *  MESITA-6473's): the place's owner, or the payer while nobody owns it;
 *  back on only for the card that is the caller's own (403 not_payer). */
export async function setPremierRenewal(placeId: string, renew: boolean): Promise<Result<{ renews: boolean }>> {
  const r = await efInvoke<{ renews?: boolean }>("business-premier-renewal", { place_id: placeId, action: renew ? "renewal_on" : "renewal_off" });
  if (!r.ok) return fail(r);
  return { ok: true, data: { renews: r.data.renews === true } };
}

/** Pro → Max on the running subscription (business-premier-start with tier
 *  2, MESITA-6473): prorated at once, or `url` the invoice to pay when Stripe
 *  holds the change. The tier changes when Stripe confirms. */
export async function upgradePremierToMax(
  placeId: string,
  returnUrl: string,
): Promise<Result<{ upgraded: boolean; pending: boolean; url: string | null }>> {
  const r = await efInvoke<{ upgraded?: boolean; pending?: boolean; url?: string }>("business-premier-start", {
    place_id: placeId,
    tier: 2,
    return_url: returnUrl,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { upgraded: r.data.upgraded === true, pending: r.data.pending === true, url: typeof r.data.url === "string" ? r.data.url : null } };
}

/** Stripe's Customer Portal for the caller's own card and invoices
 *  (business-premier-portal-start, MESITA-6473). */
export async function openPremierPortal(returnUrl: string): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url?: string }>("business-premier-portal-start", { return_url: returnUrl });
  if (!r.ok) return fail(r);
  if (typeof r.data.url !== "string") return { ok: false, error: "The card page didn't open.", code: null };
  return { ok: true, data: { url: r.data.url } };
}

// ── Claim requests (Mesita staff) ────────────────────────────────────────────

export type OwnerView = {
  id: string;
  consumer_id: string;
  name: string | null;
  phone: string | null;
  instagram_handle: string | null;
  member_number: string | null;
  /** How the manager was verified; the server's `ManagerRow["method"]`. */
  method: "phone_match" | "phone_code" | "review" | "invite";
  role: SeatRole;
  verified_at: string;
  expires_at: string;
  live: boolean;
};

export type PendingRequest = {
  id: string;
  place_id: string;
  place_name: string | null;
  consumer_id: string;
  name: string;
  role: string;
  /** The WhatsApp number to write to (MESITA-3127). */
  contact: string | null;
  /** The server's wa.me link; null when the number is not E.164, so no guessed chat opens. */
  whatsapp_url: string | null;
  note: string | null;
  created_at: string;
  phone: string | null;
  instagram_handle: string | null;
  member_number: string | null;
};

export async function listVerifications(placeId?: string): Promise<Result<{ owners: OwnerView[]; pending: PendingRequest[] }>> {
  const r = await efInvoke<{ owners: OwnerView[]; pending: PendingRequest[] }>(
    "business-verifications-list",
    placeId ? { place_id: placeId } : {},
  );
  if (!r.ok) return fail(r);
  return { ok: true, data: { owners: r.data.owners ?? [], pending: r.data.pending ?? [] } };
}

export async function decideVerification(
  input: { requestId: string; decision: "approve" | "reject"; note?: string } | { managerId: string; decision: "revoke"; note?: string },
): Promise<Result<null>> {
  const body = "managerId" in input
    ? { manager_id: input.managerId, decision: "revoke", note: input.note }
    : { request_id: input.requestId, decision: input.decision, note: input.note };
  const r = await efInvoke<{ ok: true }>("business-verification-decide", body);
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

// ── Payments (MESITA-3296) ──────────────────────────────────────────────

/** The owner's switches. `pay_cards` is the Mesita Payments switch (MESITA-3396; the key is
 *  never renamed, renaming resets live config). Cash and Credits left with
 *  MESITA-3408. Mirrors PAYMENT_KEYS in supabase/_shared/payments.ts. */
/** The owner's on/off switches (docs/atlas/place-states.md, MESITA-3589): Loyalty Cards, Pay
 *  Bill (`cash_payments`, MESITA-5605), Mesita Payments (`pay_cards`), Mesita Prepayments
 *  (`prepayments`, MESITA-3597) and its six vouchers. */
export type PaymentKey =
  /** MESITA-3946: Accept Stripe Payments, over App Payments and App Prepayments. */
  | "stripe_payments"
  | "loyalty_cards"
  | "cash_payments"
  | "pay_cards"
  | "prepayments"
  | "voucher_200"
  | "voucher_1000"
  | "voucher_5000"
  /** MESITA-6544: Payments › Bids, Take bids (default On). */
  | "bids";
/** `admin_vouchers_off` and `admin_pay_off` are Mesita's switches above the
 *  owner's (MESITA-5557): read-only here, never a key this app sets; absent
 *  from an older server. */
/** `voucher_welcome` is no switch since MESITA-6514 (business-payment-set
 *  refuses it, On or Off); the server still answers it, always false. */
export type PaymentSettings = Record<PaymentKey, boolean> & { voucher_welcome: boolean; admin_vouchers_off?: boolean; admin_pay_off?: boolean };
/** The Loyalty Cards Agreement (MESITA-3589), independent of Stripe. */
/** `signed` only at the current terms version (MESITA-5134); `outdated`: an
 *  older version is live, so the place signs the new one. */
export type LoyaltyCardsContract = {
  signed: boolean;
  outdated?: boolean;
  signed_at: string | null;
  terms_version: string | null;
  /** The text to sign: the current version. */
  text?: string;
  /** MESITA-5604: the live signature's signer and the exact text it signed
   *  (matched by its stored hash); null when unknown, never a newer text. */
  signed_by_email?: string | null;
  signed_text?: string | null;
  /** MESITA-5895: Mesita staff signed for the place; the email is then null
   *  and the page says "by Mesita". */
  signed_by_mesita?: boolean;
};
/** The Stripe Account's seven values (docs/atlas/place-states.md). */
export type StripeStage = "none" | "onboarding" | "in_review" | "connected" | "action_needed" | "payouts_paused" | "restricted";
export type PaymentAccount = {
  /** The stored account is from the other Stripe mode (a test account while
   *  payments run live, MESITA-6246): `state` reads none, and Connect Stripe
   *  replaces it. Older servers lack it. */
  other_mode?: boolean;
  state: "none" | "onboarding" | "ready" | "restricted";
  /** docs/atlas/place-states.md's seven values; older servers lack it. */
  stage?: StripeStage;
  livemode: boolean;
  country: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  requirements_due: number;
};
/** Mesita's fee on each payment, in basis points (business-payments-get). */
export type FeeRates = { bill_bps: number; voucher_bps: number; bid_bps: number };

function readFeeRates(raw: unknown): FeeRates | null {
  const o = (raw ?? null) as Record<string, unknown> | null;
  if (!o) return null;
  const ok = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0;
  return ok(o.bill_bps) && ok(o.voucher_bps) && ok(o.bid_bps) ? { bill_bps: o.bill_bps as number, voucher_bps: o.voucher_bps as number, bid_bps: o.bid_bps as number } : null;
}

export type PlacePayments = {
  can_edit: boolean;
  test_mode: boolean;
  account: PaymentAccount;
  settings: PaymentSettings;
  /** MESITA-3913: the one currency of this place's Loyalty Cards, from its
   *  country ("MXN", "USD"). Older servers lack it: MXN. */
  currency: string;
  /** The Loyalty Cards Agreement (MESITA-3589); older servers lack it. */
  contract?: LoyaltyCardsContract;
  /** MESITA-5300: the room left under the Credits Limit and how many of each
   *  voucher fit in it, alone; null when the limit is unknown. */
  stock?: { room_cents: number; left: Partial<Record<PaymentKey, number>> } | null;
  /** MESITA-3946: credit guests hold here now; null when the read failed. */
  credits_balance: { available_cents: number; pending_cents: number } | null;
  /** MESITA-4502: cash amounts waiting for Received. Not tickets. */
  cash_due?: { attempt_id: string; cash_cents: number; credit_cents?: number; guest_label: string; created_at: string }[];
  /** MESITA-5134: the package every place runs (the `cashback_defaults`
   *  row, sent as `cashback`), in basis points; null when the server sent
   *  none (the Offers table then shows the seed numbers). Read-only here:
   *  Mesita sets it in Admin › Offers. */
  package: OffersPackage | null;
  /** MESITA-5134: the package's voucher lines in the place's currency (the
   *  server's prices; the table never works one out). Empty from an older
   *  server. */
  catalog: Partial<Record<"voucher_200" | "voucher_1000" | "voucher_5000", VoucherLine>>;
  /** MESITA-5695: the place's own fee in basis points, the one the buy
   *  charges; null when the server could not read it (or an older server). */
  fee_bps: number | null;
  /** MESITA-6713: the Mesita fee each payment carries (basis points), for
   *  Payments › Switches; null from an older server. */
  fee_rates: FeeRates | null;
  /** MESITA-5134: the one Prepay flag and why not (the paused banner);
   *  absent from an older server. */
  vouchers_on_sale?: boolean;
  vouchers_paused?: "off" | "stripe" | "paused" | "no_line" | "limit" | null;
  /** MESITA-5409: the limit (Σ live credit lines), what guests hold and
   *  Mesita's fee today; null when the read failed (the box hides). */
  credit_limit: CreditLimit | null;
  /** MESITA-5409: every credit line, oldest first; null from an older server. */
  credit_lines: CreditLineView[] | null;
  /** MESITA-5409: the request box (today's rate, the catalog, the fee, the terms). */
  credit_line_catalog: CreditLineCatalog | null;
  /** MESITA-5975: the place's IANA zone, the clock its cash due prints in;
   *  America/Mexico_City from an older server (the server's own last resort). */
  timezone: string;
  /** MESITA-6649: the fee breakdown (day, week, month and one row per
   *  payment); null when the read failed or the server sent none. */
  ledger: Ledger | null;
};

/** MESITA-5134: the one package, in basis points. `returning_bps` is the
 *  cashback (a renamed key resets live config). */
export type OffersPackage = {
  returning_bps: number;
  small_bonus_bps: number;
  medium_bonus_bps: number;
  big_bonus_bps: number;
};

function readPackage(v: unknown): OffersPackage | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const keys = ["returning_bps", "small_bonus_bps", "medium_bonus_bps", "big_bonus_bps"] as const;
  if (!keys.every((k) => typeof o[k] === "number")) return null;
  return Object.fromEntries(keys.map((k) => [k, o[k] as number])) as OffersPackage;
}

/** One voucher's catalog line (MESITA-5134) and how one sale of it divides
 *  (MESITA-5695): `fee_cents` is Mesita's, `place_cents` the place's, the two
 *  add up to `price_cents`; both null when the server sent no split.
 *  `bonus_after_sec` is the bonus wait; null from an older server. */
export type VoucherLine = {
  price_cents: number;
  bonus_cents: number;
  credit_cents: number;
  bonus_after_sec: number | null;
  fee_cents: number | null;
  place_cents: number | null;
};

const num = (x: unknown) => (typeof x === "number" ? x : null);

function readCatalog(v: unknown): PlacePayments["catalog"] {
  const out: PlacePayments["catalog"] = {};
  if (!v || typeof v !== "object") return out;
  for (const k of ["voucher_200", "voucher_1000", "voucher_5000"] as const) {
    const l = (v as Record<string, unknown>)[k] as Record<string, unknown> | undefined;
    if (l && typeof l.price_cents === "number" && typeof l.bonus_cents === "number" && typeof l.credit_cents === "number") {
      // A split that does not add up to the price is no split (never shown half right).
      const fee = num(l.fee_cents);
      const place = num(l.place_cents);
      const split = fee !== null && place !== null && fee + place === l.price_cents;
      out[k] = {
        price_cents: l.price_cents,
        bonus_cents: l.bonus_cents,
        credit_cents: l.credit_cents,
        bonus_after_sec: num(l.bonus_after_sec),
        fee_cents: split ? fee : null,
        place_cents: split ? place : null,
      };
    }
  }
  return out;
}

/** MESITA-5409: the limit is the sum of the place's live credit lines
 *  (tier credit_lines); fee_bps is Mesita's fee today and fee_line_id the
 *  line it comes from (null: the Admin fee, or 5% with carried-over lines). */
export type CreditLimit = {
  limit_cents: number | null;
  outstanding_cents: number;
  currency: string;
  tier: "credit_lines";
  fee_bps: number | null;
  fee_line_id: string | null;
};

function readCreditLimit(v: unknown): CreditLimit | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.tier !== "credit_lines") return null;
  return {
    limit_cents: typeof o.limit_cents === "number" ? o.limit_cents : null,
    outstanding_cents: Number(o.outstanding_cents) || 0,
    currency: typeof o.currency === "string" ? o.currency.toUpperCase() : "MXN",
    tier: "credit_lines",
    fee_bps: typeof o.fee_bps === "number" ? o.fee_bps : null,
    fee_line_id: typeof o.fee_line_id === "string" ? o.fee_line_id : null,
  };
}


/** The Stripe account as Stripe last said it stands, and every switch.
 *  `lang` is the console's language, the credit questionnaire's (MESITA-5955):
 *  a client caller passes useLanguage()'s; a server page leaves it out and the
 *  request's own is read. */
export async function getPlacePayments(placeId: string, lang?: ConsoleLanguage): Promise<Result<PlacePayments>> {
  const language = lang ?? (await getConsoleLanguage()).language;
  const r = await efInvoke<PlacePayments>("business-payments-get", { place_id: placeId, lang: language });
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: {
      can_edit: r.data.can_edit,
      test_mode: r.data.test_mode,
      account: r.data.account,
      settings: r.data.settings,
      currency: typeof r.data.currency === "string" ? r.data.currency.toUpperCase() : "MXN",
      // MESITA-3599: dropped here, every reload read the signed agreement as "Not signed".
      contract: r.data.contract,
      credits_balance: r.data.credits_balance
        ? {
            available_cents: Number(r.data.credits_balance.available_cents) || 0,
            pending_cents: Number(r.data.credits_balance.pending_cents) || 0,
          }
        : null,
      cash_due: Array.isArray(r.data.cash_due) ? r.data.cash_due : [],
      package: readPackage((r.data as { cashback?: unknown }).cashback),
      catalog: readCatalog((r.data as { catalog?: unknown }).catalog),
      fee_bps: num((r.data as { fee_bps?: unknown }).fee_bps),
      fee_rates: readFeeRates((r.data as { fee_rates?: unknown }).fee_rates),
      ...(typeof r.data.vouchers_on_sale === "boolean" ? { vouchers_on_sale: r.data.vouchers_on_sale } : {}),
      ...(["off", "stripe", "paused", "no_line", "limit", null].includes(r.data.vouchers_paused as string | null) ? { vouchers_paused: r.data.vouchers_paused } : {}),
      credit_limit: readCreditLimit(r.data.credit_limit),
      credit_lines: readCreditLines((r.data as { credit_lines?: unknown }).credit_lines),
      credit_line_catalog: catalogWithQuestionnaire(r.data),
      timezone: typeof r.data.timezone === "string" && r.data.timezone ? r.data.timezone : "America/Mexico_City",
      ledger: readLedger((r.data as { ledger?: unknown }).ledger, typeof r.data.currency === "string" ? r.data.currency.toUpperCase() : "MXN"),
    },
  };
}

/** MESITA-5646: the request box and the questionnaire it asks, as one object
 *  for the dialog (`credit_line_catalog` and `credit_questionnaire` on the wire). */
function catalogWithQuestionnaire(data: unknown): CreditLineCatalog | null {
  const d = data as { credit_line_catalog?: unknown; credit_questionnaire?: unknown };
  const catalog = readCreditLineCatalog(d.credit_line_catalog);
  return catalog ? { ...catalog, questionnaire: readCreditQuestionnaire(d.credit_questionnaire) } : null;
}

/** MESITA-5409: sends (signs) a credit line request. Idempotent on
 *  requestId. A refusal keeps the server's code and its extra fields
 *  (rate_changed carries fx_rate, fx_date and local_cents; terms_changed
 *  the current terms_version). */
export async function requestCreditLine(
  placeId: string,
  requestId: string,
  usdCents: number,
  fxDate: string | null,
  /** MESITA-5849: the version of the terms text the dialog showed; the
   *  server stores the line only at that version (terms_changed otherwise). */
  termsVersion: string,
  /** MESITA-5646: the questionnaire's answers by question key; null only
   *  when the server sent no questions. */
  questionnaire: Record<string, AnswerValue> | null = null,
  /** MESITA-5955: the console's language; a refused answer reads in it. */
  lang: ConsoleLanguage = "en",
): Promise<{ ok: true; data: CreditLineView } | { ok: false; error: string; code: string | null; extra: Record<string, unknown> | null }> {
  const r = await efInvoke<{ line: CreditLineView }>("business-credit-line-request", {
    place_id: placeId, request_id: requestId, usd_cents: usdCents, fx_date: fxDate, terms_version: termsVersion,
    ...(questionnaire ? { questionnaire } : {}),
    lang,
  });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, extra: r.data && typeof r.data === "object" ? (r.data as Record<string, unknown>) : null };
  return { ok: true, data: r.data.line };
}

/** MESITA-6751: the owner accepts a line Mesita approved, at the rate date
 *  and terms version the dialog showed; the line is live from then. */
export async function acceptCreditLine(
  placeId: string,
  lineId: string,
  fxDate: string | null,
  termsVersion: string,
): Promise<{ ok: true; data: CreditLineView } | { ok: false; error: string; code: string | null; extra: Record<string, unknown> | null }> {
  const r = await efInvoke<{ line: CreditLineView }>("business-credit-line-accept", {
    place_id: placeId, line_id: lineId, fx_date: fxDate, terms_version: termsVersion,
  });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, extra: r.data && typeof r.data === "object" ? (r.data as Record<string, unknown>) : null };
  return { ok: true, data: r.data.line };
}

/** MESITA-5409: withdraws a request still waiting for Mesita. */
export async function withdrawCreditLine(placeId: string, lineId: string): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-credit-line-withdraw", { place_id: placeId, line_id: lineId });
  if (!r.ok) return fail(r);
  return { ok: true, data: true };
}

/** MESITA-5737: the page showed Mesita's decision on this line; it is read
 *  now on every device. Mesita staff on a place they do not run stamp
 *  nothing (the server answers ok). */
export async function markCreditDecisionSeen(placeId: string, lineId: string): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-credit-line-seen", { place_id: placeId, line_id: lineId });
  if (!r.ok) return fail(r);
  return { ok: true, data: true };
}

// ── Monitor lists (MESITA-4538) ─────────────────────────

/** One page of a Monitor list: visits, vouchers, payments or credits, each
 *  row with the ids of the rows it relates to. Owners and
 *  Mesita staff only; an editor gets `owner_only`. */
export async function listMonitor(
  placeId: string,
  kind: MonitorKind,
  filter: MonitorFilter = {},
  before?: MonitorCursor,
  /** The CSV export (MESITA-6026): the server skips the analytics it would throw away. */
  noAnalytics = false,
): Promise<Result<MonitorPage>> {
  const r = await efInvoke<MonitorPage>("business-place-monitor-list", {
    place_id: placeId,
    kind,
    ...(filter.customer ? { customer: filter.customer } : {}),
    ...(filter.id ? { id: filter.id } : {}),
    // MESITA-6728: the page's period; the server cuts rows and numbers.
    ...(filter.period ? { period: filter.period } : {}),
    ...(before ? { before } : {}),
    ...(noAnalytics ? { no_analytics: true } : {}),
  });
  if (!r.ok) return fail(r);
  // MESITA-5850: every amount reads in the currency the server names.
  if (!namesCurrency(r.data)) return { ok: false, error: EN_T("monitor.currencyMissing"), code: CURRENCY_MISSING };
  return { ok: true, data: { ...r.data, kind, rows: r.data.rows ?? [], next: r.data.next ?? null } };
}

/** Monitor › Customers: guests with money rows here, what the place owes each. */
export async function listCustomers(
  placeId: string,
  customer?: string | null,
  before?: CustomerCursor,
  /** The CSV export (MESITA-6026): no analytics, so no read of every customer. */
  noAnalytics = false,
  /** MESITA-6754: the guests seen in the period; what each is owed stays now. */
  period?: MonitorPeriod | null,
): Promise<Result<CustomersPage>> {
  const r = await efInvoke<CustomersPage>("business-place-customers-list", {
    place_id: placeId,
    ...(customer ? { customer } : {}),
    ...(period ? { period } : {}),
    ...(before ? { before } : {}),
    ...(noAnalytics ? { no_analytics: true } : {}),
  });
  if (!r.ok) return fail(r);
  if (!namesCurrency(r.data)) return { ok: false, error: EN_T("monitor.currencyMissing"), code: CURRENCY_MISSING };
  return { ok: true, data: { ...r.data, rows: r.data.rows ?? [], next: r.data.next ?? null } };
}

/** Payouts to the place's bank, read live from Stripe. */
export async function getPayouts(placeId: string, before?: string | null, period?: MonitorPeriod | null): Promise<Result<PayoutsAnswer>> {
  const r = await efInvoke<PayoutsAnswer>("business-place-payouts-get", {
    place_id: placeId,
    // MESITA-6754: payouts created in the period; the balance stays now.
    ...(period ? { period } : {}),
    ...(before ? { before } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data };
}

/** The place marks a guest's cash amount received (business-cash-receive,
 *  MESITA-4502): the closed ticket is written; a second tap returns the first
 *  outcome; a mismatched amount writes nothing. */
export async function receiveGuestCash(placeId: string, attemptId: string, amountCents: number): Promise<Result<{ outcome: string }>> {
  const r = await efInvoke<{ outcome: string }>("business-cash-receive", {
    place_id: placeId,
    attempt_id: attemptId,
    amount_cents: amountCents,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { outcome: r.data.outcome } };
}

/** One switch a call: a way to pay or one voucher; returns every switch as it
 *  now stands (MESITA-5134: each `voucher_*` offer is its own key;
 *  `loyalty_cards`, Cashback, is refused since MESITA-5145). Turning an offer on needs the
 *  credits agreement at the current version (409 `needs_contract`) and
 *  Stripe charging (409 `needs_stripe`); off is always allowed. A refusal
 *  carries its code; 500 `internal` (or no answer, code null) means the
 *  outcome is unknown. */
export async function setPlacePayment(placeId: string, key: PaymentKey, enabled: boolean): Promise<Result<PaymentSettings>> {
  const r = await efInvoke<{ settings: PaymentSettings }>("business-payment-set", { place_id: placeId, key, enabled });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.settings };
}

/** The owner agrees to the Loyalty Cards Agreement (MESITA-3589). */
export async function signLoyaltyCardsContract(placeId: string): Promise<Result<LoyaltyCardsContract>> {
  const r = await efInvoke<{ contract: LoyaltyCardsContract }>("business-loyalty-cards-contract-sign", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data.contract };
}

/** Creates the place's Stripe account if it has none and answers Stripe's hosted setup. */
export async function startPaymentOnboarding(placeId: string, returnUrl: string): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url: string }>("business-payment-onboarding-start", { place_id: placeId, return_url: returnUrl });
  if (!r.ok) return fail(r);
  return { ok: true, data: { url: r.data.url } };
}

/** A one-time link into the place's Stripe dashboard. */
export async function openPaymentDashboard(placeId: string): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url: string }>("business-payment-dashboard-open", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: { url: r.data.url } };
}

// ── Views (MESITA-3206) ──────────────────────────

export type PlaceViewsDay = { day: string; views: number; likes: number; shares: number };

/** Synthesized by the EF from the raw view events on every load (MESITA-4675). */
export type PlaceViewsAnalytics = {
  views: number;
  /** Signed-out opens (MESITA-4678): never customers. */
  anonymous: number;
  viewers: number;
  returning: number;
  views7d: number;
  views30d: number;
  viewers30d: number;
};

export type PlaceViews = {
  views: number;
  likes: number;
  shares: number;
  timezone: string;
  days: PlaceViewsDay[];
  analytics: PlaceViewsAnalytics;
};

const NO_ANALYTICS: PlaceViewsAnalytics = { views: 0, anonymous: 0, viewers: 0, returning: 0, views7d: 0, views30d: 0, viewers30d: 0 };

export async function getPlaceViews(placeId: string, period?: MonitorPeriod | null): Promise<Result<PlaceViews>> {
  const r = await efInvoke<PlaceViews>("business-place-views-get", { place_id: placeId, ...(period ? { period } : {}) });
  if (!r.ok) return fail(r);
  const { views, likes, shares, timezone, days, analytics } = r.data;
  return {
    ok: true,
    data: { views, likes, shares, timezone, days: days ?? [], analytics: analytics ?? { ...NO_ANALYTICS, views } },
  };
}

// ── Views log (MESITA-3213) ──────────────────────

export type PlaceViewEvent = {
  /** The stored kinds; `saved` reads "liked". */
  kind: "viewed" | "saved" | "shared";
  at: string;
  /** The viewer's per-place customer key (MESITA-4538). */
  customer: string | null;
  person: {
    name: string;
    avatarUrl: string | null;
    handle: string | null;
    followers: number;
    instagram: boolean;
  };
};

export type PlaceViewsLog = { events: PlaceViewEvent[]; next: string | null };

export async function listPlaceViewsLog(
  placeId: string,
  before?: string,
  customer?: string | null,
  period?: MonitorPeriod | null,
): Promise<Result<PlaceViewsLog>> {
  const r = await efInvoke<PlaceViewsLog>("business-place-views-log-list", {
    place_id: placeId,
    ...(period ? { period } : {}),
    ...(before ? { before } : {}),
    ...(customer ? { customer } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { events: r.data.events ?? [], next: r.data.next ?? null } };
}

// ── Bids (MESITA-6544) ──────────────────────────────────────────────────
// Monitor › Bids over business-bid-list and business-bid-accept. Every
// figure is the server's (Decided: the client only formats). Behind the
// `bids` flag: off, both answer 404 not_available.

export type BidGuest = { private: true; label: string } | { private: false; name: string; avatar_url: string | null };

export type BidStatus = "live" | "paid_bonus_pending" | "completed" | "expired" | "cancelled" | "failed" | "taken" | "refunded" | "disputed";

export type BidTimelineStep = { key: "sent" | "accepted" | "bonus" | "ended"; at: string };

export type PlaceBid = {
  id: string;
  status: BidStatus | null;
  status_label: string | null;
  amount_cents: number;
  currency: string;
  bonus_bps: number;
  bonus_cents: number;
  credit_cents: number;
  place_cents: number;
  /** Mesita's 10%, taken at the charge (MESITA-6768; server's). Older servers lack it. */
  fee_cents?: number;
  /** credit − place_cents: the credit given beyond the cash (server's). */
  give_cents: number;
  floor_bps: number;
  decay_bps_per_min: number;
  created_at: string;
  expires_at: string;
  seconds_left: number;
  accepted_at: string | null;
  bonus_available_at: string | null;
  fits: boolean | null;
  places_count: number;
  timeline: BidTimelineStep[];
  guest: BidGuest;
};

export type PlaceBidCredit = { available_cents: number; limit_cents: number } | null;

export type PlaceBidStats = { live: number; sent: number; ended: number; accepted: number; received_cents: number; credit_cents: number; bonus_cents: number };

export type BidCursor = { created_at: string; id: string } | null;

/** scope "live": the menu badge and the 5 s poll; "full": the page. */
/** `currency`: the place's own, lower case (MESITA-6773): its bids, its
 *  credit room and its four numbers are in it; null from an older server. */
export type PlaceBidsLive = { currency: string | null; place_credit: PlaceBidCredit; live: PlaceBid[] };
export type PlaceBids = PlaceBidsLive & {
  history: PlaceBid[];
  next: BidCursor;
  stats: PlaceBidStats;
  /** MESITA-6771: the server's answer for this caller (owner or staff); null
   *  from a server that does not say yet. */
  can_accept: boolean | null;
};

export async function getLiveBids(placeId: string): Promise<Result<PlaceBidsLive>> {
  const r = await efInvoke<PlaceBidsLive>("business-bid-list", { place_id: placeId, scope: "live" });
  if (!r.ok) return fail(r);
  return { ok: true, data: { currency: typeof r.data.currency === "string" ? r.data.currency : null, place_credit: r.data.place_credit ?? null, live: r.data.live ?? [] } };
}

export async function getBids(placeId: string, before: BidCursor = null, period?: MonitorPeriod | null): Promise<Result<PlaceBids>> {
  const r = await efInvoke<PlaceBids>("business-bid-list", {
    place_id: placeId,
    scope: "full",
    ...(before ? { before } : {}),
    // MESITA-6754: History and the four numbers follow the period.
    ...(period ? { period } : {}),
  });
  if (!r.ok) return fail(r);
  const d = r.data;
  return {
    ok: true,
    data: {
      currency: typeof d.currency === "string" ? d.currency : null,
      place_credit: d.place_credit ?? null,
      live: d.live ?? [],
      history: d.history ?? [],
      next: d.next ?? null,
      can_accept: typeof d.can_accept === "boolean" ? d.can_accept : null,
      stats: d.stats ? { ...d.stats, ended: d.stats.ended ?? 0 } : { live: 0, sent: 0, ended: 0, accepted: 0, received_cents: 0, credit_cents: 0, bonus_cents: 0 },
    },
  };
}

/** What Accept answered. `unknown`: a 500 or no answer, so the money may or
 *  may not have moved; the screen reads the list again until it settles,
 *  never shows a failure it does not know. */
export type AcceptAnswer =
  /** `won`: the answer carried the won bid; false (bid null) reads the list again. */
  | { outcome: "accepted"; won: boolean }
  | { outcome: "processing"; message: string }
  | { outcome: "refused"; status: number; code: string | null; message: string }
  | { outcome: "unknown" };

export async function acceptBid(placeId: string, bidId: string): Promise<AcceptAnswer> {
  const r = await efInvoke<{ status?: string; error?: string; bid?: unknown }>("business-bid-accept", { place_id: placeId, bid_id: bidId });
  if (r.ok) {
    if (r.status === 202 || r.data.status === "processing") return { outcome: "processing", message: r.data.error ?? "The guest's payment is still going through." };
    return { outcome: "accepted", won: !!r.data.bid };
  }
  if (r.status === 0 || (r.status >= 500 && r.status !== 503)) return { outcome: "unknown" };
  return { outcome: "refused", status: r.status, code: r.code, message: r.error };
}
