// Limits (MESITA-5708; Genesis M3): Pato prefers limits to suspensions. Each
// limit is a row in public.app_limits (its number, its window, on or off),
// his to edit. The one SQL function limit_take(key, subject) counts the
// subject's takes inside the window and either records one more, or records
// a hit in public.app_limit_hits and refuses with the time a slot frees.
//
// THE one caller of limit_take from an Edge Function. (One door takes its
// slot in SQL instead: pay_bill_open, inside the transaction that writes the
// bill, because only it knows whether a scan opens a new checkout or answers
// one already running, MESITA-5762.) A door takes a slot before the thing it
// guards (before Stripe is asked, before the SMS is sent):
//
//   const take = await limitTake(admin, "voucher_buys_per_guest_day", limitSubjectId(user.id));
//   if (take.status === "refused") return json({ ok: false, code: "limit", retry_at: take.retryAt }, 429);
//   if (take.status === "failed") return json({ ok: false, error: take.error }, 500);
//
// The subject is an id or a hash, never a phone number or a name in clear:
// LimitSubject is only made by limitSubjectId (a uuid) and limitSubjectHash
// (a hash of anything else keyed on the PHONE_HASH_KEY secret, never the
// service-role key; MESITA-5905), and the tables refuse any other shape.
//
// Adding a limit: a row in app_limits by migration and one entry in LIMITS.
// Removing one: delete its row by migration and its entry here.
// A key with no row, and a row that is off, allow and log nothing.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { bearerToken, type EFEnv, isAnonymousBearer, verifyBearer } from "./auth.ts";
import { json } from "./http.ts";
import { UUID_RE } from "./input.ts";

export type LimitInfo = {
  /** What one take is, in the console's words. */
  counts: string;
  /** What the subject is: whose count it is. Never the window: the window
   *  is the row's (app_limits.window_seconds, Pato's to edit) and the
   *  console says it beside the number (MESITA-5896). */
  per: string;
  /** Set only when the count is not a rolling window: what the console says
   *  in the window's place (MESITA-7158). */
  window?: string;
};

/** Every limit that exists. A name that is not here is not a limit. */
export const LIMITS = {
  voucher_buys_per_guest_day: { counts: "Voucher purchases", per: "guest" },
  quick_checkout_starts_per_address_hour: { counts: "Quick Checkout starts", per: "visitor address" },
  voucher_link_claims_per_account_day: { counts: "Vouchers taken through a link", per: "guest" },
  pay_bill_checkouts_per_guest_hour: { counts: "Pay Bill checkouts", per: "guest" },
  sign_in_codes_per_phone_hour: { counts: "Sign-in code requests", per: "phone number" },
  sign_in_codes_per_day: { counts: "Sign-in code texts", per: "everyone together" },
  partner_code_checks_per_session: { counts: "Partner-code checks", per: "session" },
  credit_requests_per_place_month: { counts: "Capacity requests", per: "place" },
  place_notices_per_place_week: { counts: "Notifications to card holders", per: "place" },
  free_test_adds_per_day: { counts: "Free test adds on mesita.ai", per: "everyone together" },
  google_suggests_per_caller_hour: { counts: "Google search suggestions", per: "caller" },
  reverse_geocodes_per_caller_hour: { counts: "Google place-name lookups", per: "caller" },
  ask_turns_per_member_day: { counts: "Ask turns", per: "member" },
  ask_turns_per_visitor_day: { counts: "Memo turns on the guest web", per: "visitor address" },
  ask_turns_visitors_day: { counts: "Memo turns on the guest web", per: "every visitor together" },
  premier_ad_records_per_caller_day: { counts: "Premier ad impressions and taps", per: "caller" },
  anonymous_views_per_address_place_hour: { counts: "Signed-out place clicks", per: "address and place" },
  impression_batches_per_caller_hour: { counts: "Batches of place cards seen", per: "caller" },
  share_opens_per_caller_hour: { counts: "Share-link opens recorded", per: "caller" },
  contact_messages_per_caller_hour: { counts: "Contact messages from mesita.ai", per: "visitor address" },
  inbound_calls_per_caller_day: { counts: "Calls to Mesita's reservation line", per: "caller number" },
  reward_scans_per_card_hour: { counts: "Rewards card scans", per: "card" },
  reward_gives_per_card_hour: { counts: "Rewards marked Given", per: "card" },
  // Never taken with limit_take: the month's tickets and changes are
  // the count (_shared/reservations/reservation-cap.ts).
  reservations_per_guest_month: { counts: "Reservation requests", per: "guest", window: "calendar month" },
} as const satisfies Record<string, LimitInfo>;

export type LimitKey = keyof typeof LIMITS;

export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];

export function isLimitKey(value: unknown): value is LimitKey {
  return typeof value === "string" && Object.hasOwn(LIMITS, value);
}

declare const limitSubject: unique symbol;
/** An id or a hash: what app_limit_takes and app_limit_hits may hold. */
export type LimitSubject = string & { readonly [limitSubject]: true };

/** A row's uuid as a subject (a guest, an account, a place, a checkout). */
export function limitSubjectId(id: string): LimitSubject {
  const subject = id.trim().toLowerCase();
  if (!UUID_RE.test(subject)) throw new Error("limitSubjectId: not a uuid; hash anything else with limitSubjectHash");
  return subject as LimitSubject;
}

/** The Edge Function secret that keys every hashed subject (MESITA-5905).
 *  Its own secret, never the service-role key: rotating that key (or moving
 *  to `sb_secret` keys) must not reset every hashed count. */
export const PHONE_HASH_KEY_ENV = "PHONE_HASH_KEY";

/** Thrown when PHONE_HASH_KEY is not set. A door that meets it fails closed:
 *  it never hashes with another key, and never lets the guarded act through
 *  untaken. */
export class MissingHashKeyError extends Error {
  constructor() {
    super(`limitSubjectHash: the ${PHONE_HASH_KEY_ENV} secret is not set`);
    this.name = "MissingHashKeyError";
  }
}

/** The hash key, read from PHONE_HASH_KEY. Missing or blank throws
 *  MissingHashKeyError. The one reader of the secret. */
export function limitHashKey(): string {
  const key = Deno.env.get(PHONE_HASH_KEY_ENV)?.trim();
  if (!key) throw new MissingHashKeyError();
  return key;
}

/** A keyed hash of a value that must not be stored in clear (a phone number,
 *  a session token): the same value always gives the same subject, and the
 *  table alone cannot give the value back. `hashKey` is limitHashKey()'s
 *  answer (PHONE_HASH_KEY); an empty one throws MissingHashKeyError. */
export async function limitSubjectHash(hashKey: string, value: string): Promise<LimitSubject> {
  if (!hashKey) throw new MissingHashKeyError();
  const enc = new TextEncoder();
  const keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`limit-subject:${hashKey}`)));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(value)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("") as LimitSubject;
}

export type LimitTake =
  /** One more take is recorded, or the limit is off or has no row. `again`
   *  is set when the take's ref was already taken inside the window: the act
   *  is a repeat and took no slot (MESITA-6159 dedupes Premier ads by it). */
  | { status: "allowed"; again?: true }
  /** Over the number: a hit is logged. retryAt is when a slot frees (ISO). */
  | { status: "refused"; retryAt: string | null }
  /** The take could not be asked. Nothing is known: the door decides. */
  | { status: "failed"; error: string };

/** Reads limit_take's jsonb answer. Only an explicit {ok: false, code:
 *  "limit"} is a refusal and only an explicit {ok: true} allows; any other
 *  shape is a failed take, never a silent yes or no. */
export function readLimitTake(data: unknown): LimitTake {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const o = data as { ok?: unknown; code?: unknown; retry_at?: unknown };
    if (o.ok === true) return o.code === "again" ? { status: "allowed", again: true } : { status: "allowed" };
    if (o.ok === false && o.code === "limit") {
      return { status: "refused", retryAt: typeof o.retry_at === "string" ? o.retry_at : null };
    }
  }
  return { status: "failed", error: "limit_take: unreadable answer" };
}

/** Whether `subject` was refused `key` at or after `sinceIso` (a read of
 *  app_limit_hits, never a take): the guest's screen says a refusal the
 *  other side met, MESITA-5762. A failed read throws. */
export async function limitHitSince(admin: SupabaseClient, key: LimitKey, subject: LimitSubject, sinceIso: string): Promise<boolean> {
  const { data, error } = await admin.from("app_limit_hits").select("id").eq("key", key).eq("subject", subject).gte("at", sinceIso).limit(1);
  if (error) throw new Error(`app_limit_hits: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

/** Takes one slot of `key` for `subject`. With `ref` (MESITA-5896), the id
 *  of the act the slot is for (a voucher buy's request_id, a uuid): a second
 *  take with the same ref inside the window allows and takes nothing, so two
 *  taps of one purchase at the same moment spend one slot. */
export async function limitTake(admin: SupabaseClient, key: LimitKey, subject: LimitSubject, ref?: string): Promise<LimitTake> {
  let args: Record<string, string> = { p_key: key, p_subject: subject };
  if (ref !== undefined) {
    const r = ref.trim().toLowerCase();
    if (!UUID_RE.test(r)) return { status: "failed", error: "limit_take: the ref must be a uuid" };
    args = { ...args, p_ref: r };
  }
  const { data, error } = await admin.rpc("limit_take", args);
  if (error) return { status: "failed", error: `limit_take: ${error.message}` };
  return readLimitTake(data);
}

/** Gives back one slot of `key` for `subject`: deletes the subject's newest
 *  take, for a door whose take guarded nothing in the end (MESITA-5760: a
 *  buy refused before its row). Any one of the subject's takes counts the
 *  same, so the newest is removed. Two give-backs racing on one row delete
 *  it once; the other slot stays taken, which errs toward fewer, never more.
 *  With `ref` (MESITA-5896) it deletes that act's own take and no other: an
 *  act that took nothing gives nothing back. */
export async function limitGiveBack(
  admin: SupabaseClient,
  key: LimitKey,
  subject: LimitSubject,
  ref?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (ref !== undefined) {
    const { error: refErr } = await admin.from("app_limit_takes").delete()
      .eq("key", key).eq("subject", subject).eq("ref", ref.trim().toLowerCase());
    if (refErr) return { ok: false, error: `limit_give_back_delete: ${refErr.message}` };
    return { ok: true };
  }
  const { data, error } = await admin.from("app_limit_takes").select("id")
    .eq("key", key).eq("subject", subject)
    .order("at", { ascending: false }).order("id", { ascending: false }).limit(1);
  if (error) return { ok: false, error: `limit_give_back_read: ${error.message}` };
  const id = (data as Array<{ id: number }> | null)?.[0]?.id;
  if (id === undefined) return { ok: true };
  const { error: delErr } = await admin.from("app_limit_takes").delete().eq("id", id);
  if (delErr) return { ok: false, error: `limit_give_back_delete: ${delErr.message}` };
  return { ok: true };
}

// ── Doors open to anyone (MESITA-5969) ───────────────────────────────────
//
// consumer-places-suggest and consumer-geocode-reverse answer callers with
// no session, and each call is a paid Google request. Their limits count per
// caller: the signed-in user's id, else a keyed hash of the address the
// platform's edge saw (cf-connecting-ip, then x-real-ip; never
// x-forwarded-for, which the client writes). The address is never stored in
// clear.

/** Whose count a take at an open door is. `userId` is the caller's id when
 *  the door already knows it; otherwise the bearer is read here (a project
 *  key or an anon-role JWT is no person; a session that does not verify
 *  counts by address). Null when neither an id nor an address is known: the
 *  door then takes nothing. An address with PHONE_HASH_KEY unset throws
 *  MissingHashKeyError: the door answers 500 and does nothing (fails closed). */
export async function callerLimitSubject(
  req: Request,
  env: EFEnv,
  userId?: string | null,
): Promise<LimitSubject | null> {
  let id = userId ?? null;
  if (id === null && userId === undefined) {
    const token = bearerToken(req);
    if (!isAnonymousBearer(token, req, env.anonKey)) {
      const user = await verifyBearer(token!, env).catch(() => null);
      id = user?.id ?? null;
    }
  }
  if (id && UUID_RE.test(id.trim().toLowerCase())) return limitSubjectId(id);
  // The edge's address, never x-forwarded-for (probed live, MESITA-3535).
  const address = callerAddress(req);
  if (!address) return null;
  return await limitSubjectHash(limitHashKey(), `address:${address}`);
}

/** The address the platform's edge saw (cf-connecting-ip, then x-real-ip;
 *  never x-forwarded-for, which the client writes), or null. */
export function callerAddress(req: Request): string | null {
  return edgeAddress(req.headers);
}

/** callerAddress for a door that holds only the headers: the one place the
 *  two edge headers are read for a limit. A blank header counts as absent,
 *  so the answer is a non-empty trimmed string or null. */
export function edgeAddress(headers: Headers): string | null {
  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || null;
}

/** Takes one slot of `key` for the caller at an open door, before the paid
 *  call. Over the limit (the hit is logged by limit_take in app_limit_hits):
 *  a 429 carrying `refusal.code`, `retry_at` and `refusal.error`. Null means
 *  go on: allowed, no subject, or a take that could not be asked (an open
 *  door fails open: a database hiccup never takes search down). */
export async function callerLimitRefusal(
  admin: SupabaseClient,
  fnName: string,
  key: LimitKey,
  subject: LimitSubject | null,
  refusal: { code: string; error: string },
): Promise<Response | null> {
  if (subject === null) {
    console.warn(`[${fnName}] limit ${key}: no caller id or address, nothing taken`);
    return null;
  }
  const take = await limitTake(admin, key, subject);
  if (take.status === "failed") {
    console.warn(`[${fnName}] limit ${key}: ${take.error}`);
    return null;
  }
  if (take.status === "allowed") return null;
  console.warn(`[${fnName}] limit ${key} hit by ${subject}`);
  return json({ ok: false, code: refusal.code, limit: key, retry_at: take.retryAt, error: refusal.error }, 429);
}
