// Partner codes (MESITA-5716; Genesis I1, I2, point 20): the check a checkout
// makes while the payer types a code. A partner shares one code; a place that
// pays Mesita with it gets PARTNER_DISCOUNT_PERCENT off, and the partner earns
// PARTNER_COMMISSION_PERCENT of what was actually paid. The two numbers live
// here and nowhere else.
//
// The check answers one of four words and writes nothing to any purchase:
//
//   ok         the code works: the code as stored and the discount percent
//   not_found  "This code doesn't exist": unknown, malformed, deactivated by
//              Pato or the partner, or its partner left the program
//   expired    "This code has expired": past expires_at, unless it is less
//              than a day past and renews at the next daily roll (MESITA-5784)
//   own_code   the payer is the code's partner, or the code's partner owns
//              the place being paid for (open question 11: no)
//
// Input is trimmed, its characters checked (ASCII letters and digits only),
// then upper-cased, so "mesa2026" checks as the stored "MESA2026" and
// "straße" is refused before upper-casing could make it "STRASSE"
// (MESITA-5894). The answer never carries the partner's name, phone or
// account: only the word, the stored code, the percent, and the prices.
//
// The price on the screen is the server's (MESITA-5894): the check takes the
// list amounts the screen shows (`list_cents`) and answers each one's charge
// with this file's one rounding (partnerPrice), the same the starts charge.
// A body { probe: true } answers only whether partner codes are on: one flag
// read, no limit slot and no lookup, so a paid card decides whether to show
// the field without a Stripe call. While genesis_partners is off the check
// answers 404 not_available.
//
// Two functions call it, one per caller word: consumer-partner-code-check
// (the add-a-place card and the Upgrade page) and business-partner-code-check
// (Business Console › Premier). Both go through answerPartnerCodeCheck, which
// takes a slot of the partner_code_checks_per_session limit (MESITA-5708) for
// the account before any lookup; a malformed string is answered without a
// lookup and without a slot.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { limitSubjectId, limitTake } from "../core/limits.ts";
import { isLiveManager } from "../business/place-access.ts";
import { isUuid } from "../places/place-id.ts";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { insertPartnerCode } from "./admin.ts";
import { partnerCodeView, partnersNotAvailable, readPartner, readPartnerCodes } from "./reads.ts";

/** What a valid code takes off what a place pays Mesita (I1). */
export const PARTNER_DISCOUNT_PERCENT = 10;
/** What the partner earns of the amount actually paid, after the discount (I1). */
export const PARTNER_COMMISSION_PERCENT = 30;

/** The stored shape: 4 to 15 capital letters and digits (partner_codes.code's check). */
export const PARTNER_CODE_RE = /^[A-Z0-9]{4,15}$/;

/** What a typed code may hold before it is upper-cased: ASCII letters and
 *  digits only. Checked first, since upper-casing can turn one character
 *  into two letters ("ß" → "SS"). */
const TYPED_CODE_RE = /^[A-Za-z0-9]{4,15}$/;

/** The typed string as it would be stored, or null when no code could have
 *  that shape. Pure. */
export function normalizePartnerCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const typed = raw.trim();
  if (!TYPED_CODE_RE.test(typed)) return null;
  const code = typed.toUpperCase();
  return PARTNER_CODE_RE.test(code) ? code : null;
}

export type PartnerCodeRefusal = "not_found" | "expired" | "own_code";

/** A start's refusal of a sent code while genesis_partners is off: the code
 *  is never dropped silently, since the screen showed its discount. */
export type PartnerCodesOff = "partner_codes_off";

/** The sentences the screens print, in the guest's language. */
export const PARTNER_CODE_SENTENCES: Record<PartnerCodeRefusal | PartnerCodesOff | "limit", { en: string; es: string }> = {
  not_found: { en: "This code doesn't exist", es: "Este código no existe" },
  expired: { en: "This code has expired", es: "Este código ya expiró" },
  own_code: { en: "You can't use your own code", es: "No puedes usar tu propio código" },
  limit: { en: "Too many codes tried. Try again later", es: "Demasiados códigos probados. Intenta más tarde" },
  partner_codes_off: {
    en: "Partner codes aren't available right now. Remove the code to pay the full price",
    es: "Los códigos de partner no están disponibles ahora. Quita el código para pagar el precio completo",
  },
};

export type PartnerCodeCheck =
  | { status: "ok"; code: string; discountPercent: number }
  | { status: PartnerCodeRefusal };

type CodeRow = {
  code: string;
  expires_at: string;
  deactivated_at: string | null;
  partner: { consumer_id: string | null; deactivated_at: string | null } | null;
};

/** Checks a typed code for this payer (and the place being paid for, when
 *  there is one). Reads only; throws on a failed read. */
export async function checkPartnerCode(
  admin: SupabaseClient,
  input: { code: unknown; payerId: string; placeId?: string | null },
  now: number = Date.now(),
): Promise<PartnerCodeCheck> {
  const code = normalizePartnerCode(input.code);
  if (!code) return { status: "not_found" };

  const { data, error } = await admin
    .from("partner_codes")
    .select("code, expires_at, deactivated_at, partner:partners(consumer_id, deactivated_at)")
    .eq("code", code)
    .maybeSingle();
  if (error) throw new Error(`partner_codes: ${error.message}`);
  const row = data as CodeRow | null;
  if (!row || row.deactivated_at || !row.partner || row.partner.deactivated_at) return { status: "not_found" };

  const expires = Date.parse(row.expires_at);
  if (!Number.isFinite(expires)) return { status: "expired" };
  if (expires <= now && !(await renewsInGrace(admin, row.code, expires, now))) return { status: "expired" };

  const partnerAccount = row.partner.consumer_id;
  if (partnerAccount && partnerAccount === input.payerId) return { status: "own_code" };
  if (partnerAccount && input.placeId) {
    const { data: owners, error: ownerErr } = await admin
      .from("place_members")
      .select("revoked_at, expires_at")
      .eq("place_id", input.placeId)
      .eq("consumer_id", partnerAccount)
      .eq("role", "owner")
      .is("revoked_at", null);
    if (ownerErr) throw new Error(`place_members: ${ownerErr.message}`);
    const rows = (owners ?? []) as Array<{ revoked_at: string | null; expires_at: string }>;
    if (rows.some((m) => isLiveManager(m, now))) return { status: "own_code" };
  }

  return { status: "ok", code: row.code, discountPercent: PARTNER_DISCOUNT_PERCENT };
}

// ── Renewal (MESITA-5784; Genesis I2, point 20, open question 12) ──────────
//
// A code that earned in its 12 months (a paid purchase used it) renews for 12
// more: the daily pg_cron job partner-codes-roll moves its expires_at. Between
// its date and that run the code would read expired, so for less than a day
// past expires_at the check asks the same SQL rule the roll uses
// (partner_code_renews) and, if it renews, treats the code as live.

/** How long past expires_at a code that will renew still works. */
export const PARTNER_CODE_RENEWAL_GRACE_MS = 24 * 60 * 60 * 1000;

/** Whether a code past its date by less than the grace renews at the next
 *  roll. Throws on a failed read. */
async function renewsInGrace(admin: SupabaseClient, code: string, expires: number, now: number): Promise<boolean> {
  if (now - expires >= PARTNER_CODE_RENEWAL_GRACE_MS) return false;
  const { data, error } = await admin.rpc("partner_code_renews", { p_code: code });
  if (error) throw new Error(`partner_code_renews: ${error.message}`);
  return data === true;
}

/** How many list amounts one check prices. */
export const MAX_PRICED_AMOUNTS = 8;

/** The body's `list_cents`: the list amounts the screen shows, each a
 *  positive integer of minor units; null when malformed. Missing is none. Pure. */
export function listAmountsOf(raw: unknown): number[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_PRICED_AMOUNTS) return null;
  if (!raw.every((n) => Number.isSafeInteger(n) && (n as number) > 0)) return null;
  return [...new Set(raw as number[])];
}

/** The whole reply of both check functions, after their door: the flag, the
 *  body, the limit, the check. Body: { code: string, place_id?: uuid,
 *  list_cents?: number[] } or { probe: true }.
 *
 *  200 { ok: true, on: true }                                   a probe
 *  200 { ok: true, code: "ok", partner_code, discount_percent, prices: [{ list_cents, charge_cents }] }
 *  200 { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } }
 *  429 { ok: false, code: "limit", retry_at, error, message: { en, es } }
 *  400 { ok: false, code: "invalid", error }
 *  404 { ok: false, code: "not_available", error }              genesis_partners off */
export async function answerPartnerCodeCheck(
  admin: SupabaseClient,
  user: AuthedUser,
  body: Record<string, unknown>,
  fnName: string,
): Promise<Response> {
  if (!(await flagOn(admin, "genesis_partners"))) return partnersNotAvailable();
  if (body.probe === true) return json({ ok: true, on: true });

  const { code: raw, place_id: placeId } = body;
  if (typeof raw !== "string") return json({ ok: false, code: "invalid", error: "code must be a string" }, 400);
  if (placeId !== undefined && placeId !== null && !isUuid(placeId)) {
    return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  }
  const amounts = listAmountsOf(body.list_cents);
  if (!amounts) {
    return json({ ok: false, code: "invalid", error: `list_cents must be at most ${MAX_PRICED_AMOUNTS} positive whole amounts` }, 400);
  }
  if (!normalizePartnerCode(raw)) return refusal("not_found");

  const take = await limitTake(admin, "partner_code_checks_per_session", limitSubjectId(user.id));
  if (take.status === "failed") return json({ ok: false, error: take.error }, 500);
  if (take.status === "refused") {
    console.warn(`[${fnName}] limit partner_code_checks_per_session hit by account ${user.id}`);
    return limitRefusal(take.retryAt);
  }

  let result: PartnerCodeCheck;
  try {
    result = await checkPartnerCode(admin, { code: raw, payerId: user.id, placeId: (placeId as string | null) ?? null });
  } catch (err) {
    console.error(`[${fnName}] ${err instanceof Error ? err.message : String(err)}`);
    return json({ ok: false, error: "The code could not be checked" }, 500);
  }
  if (result.status !== "ok") return refusal(result.status);
  const okCode = result.code;
  return json({
    ok: true,
    code: "ok",
    partner_code: okCode,
    discount_percent: result.discountPercent,
    prices: amounts.map((list) => ({ list_cents: list, charge_cents: partnerPrice(list, okCode).charge_cents })),
  });
}

function limitRefusal(retryAt: string | null): Response {
  const { en, es } = PARTNER_CODE_SENTENCES.limit;
  return json({ ok: false, code: "limit", retry_at: retryAt, error: en, message: { en, es } }, 429);
}

function refusal(word: PartnerCodeRefusal): Response {
  return json(partnerCodeRefusalBody(word));
}

/** A refused code's answer body, the same one the check functions send. */
export function partnerCodeRefusalBody(word: PartnerCodeRefusal | PartnerCodesOff): Record<string, unknown> {
  const { en, es } = PARTNER_CODE_SENTENCES[word];
  return { ok: false, code: word, error: en, message: { en, es } };
}

// ── The discount at a start (MESITA-5752; Genesis I1, I2, point 20) ─────────
//
// Three starts sell what a place pays Mesita: consumer-place-create-start
// (the place, with or without a year of Premier), consumer-premier-refill-start
// and business-premier-start (a plan, an upgrade, a renewal). Each takes an
// optional `partner_code` and checks it again here: a check the screen made
// is never trusted. A refused code stops the start with the check's own word;
// it never charges the full price instead. A code sent while genesis_partners
// is off stops the start too (partner_codes_off, MESITA-5894): the screen
// showed the discounted total, so Checkout never opens at the list price
// behind it; the guest removes the code and Pay shows the full price.
// Voucher sales take no code.
//
// The discount is PARTNER_DISCOUNT_PERCENT of the whole payment, rounded half
// up to the minor unit: floor((list × 10 + 50) / 100). The charge is list −
// discount; Stripe's lines carry the discounted amounts and no Stripe coupon
// is used. The purchase row stores the code, the list amount and the
// discount; settle trusts only a session for the stored (discounted) amount.

/** What a start does with the `partner_code` it was sent. */
export type StartPartnerCode =
  /** No code sent (missing, null or blank). */
  | { status: "none" }
  /** genesis_partners is off: the start refuses with partner_codes_off. */
  | { status: "not_available" }
  | { status: "ok"; code: string }
  | { status: PartnerCodeRefusal };

/** Was a code sent at all? Missing, null and a blank string are no code. */
export function partnerCodeSent(raw: unknown): boolean {
  if (raw === undefined || raw === null) return false;
  return !(typeof raw === "string" && raw.trim() === "");
}

/** The start's own check of the code it was sent. Reads only; throws on a
 *  failed read. `placeId` is the place being paid for, when one exists. */
export async function partnerCodeForStart(
  admin: SupabaseClient,
  input: { raw: unknown; payerId: string; placeId?: string | null },
  now: number = Date.now(),
): Promise<StartPartnerCode> {
  if (!partnerCodeSent(input.raw)) return { status: "none" };
  if (!(await flagOn(admin, "genesis_partners"))) return { status: "not_available" };
  const check = await checkPartnerCode(admin, { code: input.raw, payerId: input.payerId, placeId: input.placeId ?? null }, now);
  return check.status === "ok" ? { status: "ok", code: check.code } : { status: check.status };
}

/** PARTNER_DISCOUNT_PERCENT of a list amount in minor units, rounded half
 *  up. 99900 → 9990, 49315 → 4932, 1000 → 100. Pure. */
export function partnerDiscountCents(listCents: number): number {
  if (!Number.isSafeInteger(listCents) || listCents <= 0) return 0;
  return Math.floor((listCents * PARTNER_DISCOUNT_PERCENT + 50) / 100);
}

/** What one payment costs with a code (or without one: discount 0). */
export type PartnerPrice = {
  partner_code: string | null;
  list_cents: number;
  discount_cents: number;
  /** What Stripe charges: list − discount. */
  charge_cents: number;
};

/** The price of a payment listed at `listCents`, with this code or none. Pure. */
export function partnerPrice(listCents: number, code: string | null): PartnerPrice {
  const discount = code ? partnerDiscountCents(listCents) : 0;
  return { partner_code: code, list_cents: listCents, discount_cents: discount, charge_cents: listCents - discount };
}

/** A payment's discount spread over its lines, so the discounted lines add
 *  up to the discounted total to the cent: each line but the last takes its
 *  own rounded share, the last takes what is left. Answers each line's
 *  charge. Pure. */
export function discountedLines(lines: readonly number[], discountCents: number): number[] {
  let left = discountCents;
  return lines.map((cents, i) => {
    const share = i === lines.length - 1 ? left : Math.min(left, partnerDiscountCents(cents));
    left -= share;
    return cents - share;
  });
}

/** The refusal a start answers for its checked code, or null when the
 *  start goes on (no code, or a good one). Pure. */
export function startCodeRefusal(code: StartPartnerCode): Record<string, unknown> | null {
  if (code.status === "not_available") return partnerCodeRefusalBody("partner_codes_off");
  if (code.status === "not_found" || code.status === "expired" || code.status === "own_code") return partnerCodeRefusalBody(code.status);
  return null;
}

/** A start's answer fields for its code: the code, list and discount when
 *  one was applied. */
export function partnerAnswerFields(
  code: StartPartnerCode,
  price: { list_cents: number; discount_cents: number },
): Record<string, unknown> {
  if (code.status !== "ok") return {};
  return { partner_code: code.code, list_cents: price.list_cents, discount_cents: price.discount_cents };
}

// ── A partner creates their code (MESITA-5743; Genesis I2, I4) ─────────────
//
// consumer-partner-code-create. The guest must be a partner (a partners row
// that has not left the program). The word is any one the partner chooses:
// trimmed, upper-cased, then 4 to 15 letters and digits, no spaces. One
// live code per partner: a partner with a live code answers
// has_active_code. A word is unique across Mesita for ever: a word another
// partner holds or ever held (or this partner held before) answers taken.
// The code works for PARTNER_CODE_MONTHS from its creation. The reads below
// answer the common case; under a race the database is the last word
// (admin.ts insertPartnerCode), so two creates at the same instant leave
// one code. Behind genesis_partners: off, 404 not_available before any read.
//
// The answer `taken` says whether a word exists, so each create that reaches
// that lookup takes a slot of partner_code_checks_per_session, the same
// budget as the checkout's check: a word cannot be probed faster by creating
// than by checking (MESITA-5894).

/** How long a new code works. */
export const PARTNER_CODE_MONTHS = 12;

/** When a code created at `now` expires: the same instant PARTNER_CODE_MONTHS
 *  calendar months later, in UTC. Pure. */
export function partnerCodeExpiry(now: number): string {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() + PARTNER_CODE_MONTHS);
  return d.toISOString();
}

/** Why a word cannot be a code: characters other than letters and digits
 *  (a space included), fewer than 4, or more than 15. */
export type PartnerCodeShapeRefusal = "characters" | "too_short" | "too_long";

/** The reason a typed word cannot be stored, or null when it can. The
 *  characters are checked before upper-casing ("straße" is refused, not
 *  stored as "STRASSE"). Pure. */
export function partnerCodeShapeRefusal(raw: string): PartnerCodeShapeRefusal | null {
  const typed = raw.trim();
  if (!/^[A-Za-z0-9]*$/.test(typed)) return "characters";
  if (typed.length < 4) return "too_short";
  if (typed.length > 15) return "too_long";
  return null;
}

type CreateRefusal = "invalid" | "taken" | "has_active_code" | "not_partner" | "partner_deactivated" | "try_again" | "limit";

/** The sentences the partners site prints. */
export const PARTNER_CODE_CREATE_SENTENCES: Record<Exclude<CreateRefusal, "invalid"> | PartnerCodeShapeRefusal, { en: string; es: string }> = {
  try_again: {
    en: "Your previous code is still ending. Try again in a minute",
    es: "Tu código anterior aún está terminando. Intenta de nuevo en un minuto",
  },
  limit: PARTNER_CODE_SENTENCES.limit,
  characters: { en: "Use only letters and numbers, no spaces", es: "Usa solo letras y números, sin espacios" },
  too_short: { en: "Use at least 4 letters or numbers", es: "Usa al menos 4 letras o números" },
  too_long: { en: "Use at most 15 letters or numbers", es: "Usa como máximo 15 letras o números" },
  taken: { en: "This code is taken. Try another one", es: "Este código ya está en uso. Prueba otro" },
  has_active_code: { en: "You already have a code", es: "Ya tienes un código" },
  not_partner: { en: "Connect Stripe first to join the Partners program", es: "Conecta Stripe primero para unirte al programa de Partners" },
  partner_deactivated: { en: "This account is no longer in the Partners program", es: "Esta cuenta ya no está en el programa de Partners" },
};

function createRefusal(
  word: CreateRefusal,
  status: number,
  sentence: keyof typeof PARTNER_CODE_CREATE_SENTENCES,
  extra: Record<string, unknown> = {},
): Response {
  const { en, es } = PARTNER_CODE_CREATE_SENTENCES[sentence];
  return json({ ok: false, code: word, ...extra, error: en, message: { en, es } }, status);
}

/** consumer-partner-code-create's whole reply, after its door.
 *  Body: { code: string }   (any case; trimmed and upper-cased)
 *
 *  200 { ok: true, partner_code: { code, status: "active", created_at, expires_at, ended_at: null } }
 *  400 { ok: false, code: "invalid", reason: "characters" | "too_short" | "too_long", error, message }
 *  403 { ok: false, code: "not_partner", error, message }
 *  404 { ok: false, code: "not_available", error }            genesis_partners off
 *  409 { ok: false, code: "has_active_code", partner_code, error, message }   partner_code never null
 *  409 { ok: false, code: "taken" | "partner_deactivated", error, message }
 *  409 { ok: false, code: "try_again", error, message }   the database still holds the last code live
 *  429 { ok: false, code: "limit", retry_at, error, message }
 *  500 { ok: false, error } */
export async function createPartnerCode(
  admin: SupabaseClient,
  user: AuthedUser,
  body: Record<string, unknown>,
  now: number = Date.now(),
): Promise<Response> {
  if (!(await flagOn(admin, "genesis_partners"))) return partnersNotAvailable();

  const raw = body.code;
  const shape = typeof raw === "string" ? partnerCodeShapeRefusal(raw) : "characters";
  const code = normalizePartnerCode(raw);
  if (shape || !code) return createRefusal("invalid", 400, shape ?? "characters", { reason: shape ?? "characters" });

  try {
    const partner = await readPartner(admin, user.id);
    if (!partner) return createRefusal("not_partner", 403, "not_partner");
    if (partner.deactivated_at) return createRefusal("partner_deactivated", 409, "partner_deactivated");

    const current = partnerCodeView(await readPartnerCodes(admin, partner.id), now);
    if (current?.status === "active") return createRefusal("has_active_code", 409, "has_active_code", { partner_code: current });

    // Past here the answer says whether the word exists: one slot.
    const take = await limitTake(admin, "partner_code_checks_per_session", limitSubjectId(user.id));
    if (take.status === "failed") throw new Error(`limit: ${take.error}`);
    if (take.status === "refused") {
      console.warn(`[consumer-partner-code-create] limit partner_code_checks_per_session hit by account ${user.id}`);
      return createRefusal("limit", 429, "limit", { retry_at: take.retryAt });
    }

    const { data: held, error: heldErr } = await admin.from("partner_codes").select("id").eq("code", code).maybeSingle();
    if (heldErr) throw new Error(`partner_codes: ${heldErr.message}`);
    if (held) return createRefusal("taken", 409, "taken");

    const made = await insertPartnerCode(admin, { partnerId: partner.id, code, expiresAt: partnerCodeExpiry(now) });
    if (made.status === "taken") return createRefusal("taken", 409, "taken");
    if (made.status === "has_active_code") {
      // The database holds a code live over this instant (23P01): another
      // create won, or the last code's end is a moment ahead on the
      // database's clock. Read again: a live one is answered with its code;
      // else the guest is told to try again, never "you have a code" with
      // no code.
      const live = partnerCodeView(await readPartnerCodes(admin, partner.id), now);
      if (live?.status === "active") return createRefusal("has_active_code", 409, "has_active_code", { partner_code: live });
      return createRefusal("try_again", 409, "try_again");
    }
    console.log("partner_code_created", JSON.stringify({ partner_id: partner.id, code: made.row.code }));
    return json({ ok: true, partner_code: partnerCodeView([made.row], now) });
  } catch (err) {
    console.error(`[consumer-partner-code-create] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "The code could not be created" }, 500);
  }
}
