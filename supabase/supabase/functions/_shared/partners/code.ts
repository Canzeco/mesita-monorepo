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
//              than the grace (25h) past and renews at the next daily roll
//              (MESITA-5784, MESITA-5934)
//   own_code   never answered: a partner may use their own code, for any
//              place (MESITA-6698, Pato, 2026-12-11)
//
// Input loses its spaces and dashes (a code shows as XXXX-XXXX), its
// characters are checked (ASCII letters and digits only), then it is
// upper-cased, so "mesa2026" checks as the stored "MESA2026" and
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
// Four functions call it: consumer-partner-code-check (the add-a-place card
// and the Upgrade page), business-partner-code-check (Business Console ›
// Premier and Create a place) and, with no sign-in, through
// answerAnonymousPartnerCodeCheck, consumer-place-create-anonymous-get
// (mesita.ai's Create a place, MESITA-6759) and consumer-premier-anonymous-get
// (a place's Upgrade page, MESITA-6904). All go through
// answerPartnerCodeCheck, which takes a slot of the
// partner_code_checks_per_session limit (MESITA-5708) before any lookup, for
// the account, or for a keyed hash of the address when nobody is signed in; a
// malformed string is answered without a lookup and without a slot.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser, EFEnv } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { callerLimitSubject, type LimitSubject, limitSubjectId, limitTake } from "../core/limits.ts";
import { isUuid } from "../places/place-id.ts";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { inRenewalGrace, insertPartnerCode, PARTNER_CODE_MONTHS, partnerCodeRenews } from "./admin.ts";
import { ensurePartner, partnerNoProfile } from "./join.ts";
import { partnerCodeView, partnersNotAvailable, readPartnerCodeView } from "./reads.ts";

export { PARTNER_CODE_MONTHS, PARTNER_CODE_RENEWAL_GRACE_MS } from "./admin.ts";

/** What a valid code takes off what a place pays Mesita (I1): 20 since
 *  MESITA-6759 (Pato, 2026-12-11), 10 before. */
export const PARTNER_DISCOUNT_PERCENT = 20;
/** What the partner earns of the amount actually paid, after the discount (I1). */
export const PARTNER_COMMISSION_PERCENT = 50;

/** The stored shape: 3 to 15 capital letters and digits (partner_codes.code's
 *  check, MESITA-6740). A new code is 3 to 6 letters (CHOSEN_CODE_RE);
 *  longer ones made before keep working. */
export const PARTNER_CODE_RE = /^[A-Z0-9]{3,15}$/;

/** What a typed code may hold before it is upper-cased: ASCII letters and
 *  digits only. Checked first, since upper-casing can turn one character
 *  into two letters ("ß" → "SS"). */
const TYPED_CODE_RE = /^[A-Za-z0-9]{3,15}$/;

/** A code an influencer types for themself (MESITA-6740, Pato 2026-12-11:
 *  "3-6 letters, unique, no spaces, only letters"): ASCII letters only,
 *  stored in capitals, so PATO and pato are one code. */
const CHOSEN_CODE_RE = /^[A-Za-z]{3,6}$/;

/** The typed choice as it would be stored, or null when it is not 3 to 6
 *  letters. Separators drop first, as for any typed code. Pure. */
export function chosenPartnerCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const typed = raw.replace(CODE_SEPARATORS_RE, "");
  return CHOSEN_CODE_RE.test(typed) ? typed.toUpperCase() : null;
}

/** What a phone or a person adds between the characters of a code: spaces
 *  of every kind (NBSP included), ASCII and Unicode dashes (a code is shown
 *  grouped as XXXX-XXXX, and iOS turns "-" into "–"), and zero-width
 *  characters. Stripped before the ASCII check (MESITA-6280). */
const CODE_SEPARATORS_RE = /[\s\u00A0\u2010-\u2015\u200B-\u200D\uFEFF-]/g;

/** The typed string as it would be stored, or null when no code could have
 *  that shape. Pure. */
export function normalizePartnerCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const typed = raw.replace(CODE_SEPARATORS_RE, "");
  if (!TYPED_CODE_RE.test(typed)) return null;
  const code = typed.toUpperCase();
  return PARTNER_CODE_RE.test(code) ? code : null;
}

/** The symbols a drawn code takes (MESITA-6280, letters only since
 *  MESITA-6740): consonants, so a code cannot spell a word, and none of
 *  I L O, so it reads back without doubt. 20 symbols. A code is drawn only
 *  for an app that sends no choice. */
export const PARTNER_CODE_ALPHABET = "BCDFGHJKMNPQRSTVWXYZ";
/** A drawn code's length: 20^6 = 6.4e7 codes. */
export const PARTNER_CODE_LENGTH = 6;
/** Random bytes at or past this are dropped, so every symbol is equally
 *  likely: 240 = 256 − 256 mod 20. */
export const PARTNER_CODE_BYTE_BOUND = 256 - (256 % PARTNER_CODE_ALPHABET.length);

/** A fresh code: PARTNER_CODE_LENGTH symbols of PARTNER_CODE_ALPHABET from
 *  crypto random bytes, by rejection sampling. `bytes` is the byte source
 *  (crypto.getRandomValues by default). */
export function generatePartnerCode(
  bytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  let out = "";
  while (out.length < PARTNER_CODE_LENGTH) {
    for (const b of bytes(PARTNER_CODE_LENGTH * 2)) {
      if (b >= PARTNER_CODE_BYTE_BOUND) continue;
      out += PARTNER_CODE_ALPHABET[b % PARTNER_CODE_ALPHABET.length];
      if (out.length === PARTNER_CODE_LENGTH) break;
    }
  }
  return out;
}

export type PartnerCodeRefusal = "not_found" | "expired" | "own_code";

/** A start's refusal of a sent code while genesis_partners is off: the code
 *  is never dropped silently, since the screen showed its discount. */
type PartnerCodesOff = "partner_codes_off";

/** The sentences the screens print, in the guest's language. */
const PARTNER_CODE_SENTENCES: Record<PartnerCodeRefusal | PartnerCodesOff | "limit", { en: string; es: string }> = {
  not_found: { en: "This code doesn't exist", es: "Este código no existe" },
  expired: { en: "This code has expired", es: "Este código ya expiró" },
  own_code: { en: "You can't use your own code", es: "No puedes usar tu propio código" },
  limit: { en: "Too many codes tried. Try again later", es: "Demasiados códigos probados. Intenta más tarde" },
  partner_codes_off: {
    en: "Referral codes aren't available right now. Remove the code to pay the full price",
    es: "Los códigos de referido no están disponibles ahora. Quita el código para pagar el precio completo",
  },
};

type PartnerCodeCheck =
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
  input: { code: unknown; payerId: string | null; placeId?: string | null },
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
  if (expires <= now && !(inRenewalGrace(row, now) && await partnerCodeRenews(admin, row.code))) return { status: "expired" };

  // MESITA-6698 (Pato, 2026-12-11): an owner may use their own code. The
  // check never refuses the code's partner paying, or paying for a place
  // they own; `own_code` stays a word old clients know.
  return { status: "ok", code: row.code, discountPercent: PARTNER_DISCOUNT_PERCENT };
}

// Renewal (MESITA-5784; Genesis I2, point 20, open question 12): a code that
// earned in its 12 months renews for 12 more at the daily roll. Between its
// date and that run the check asks the roll's own rule for a code past its
// date by less than the grace (admin.ts inRenewalGrace, partnerCodeRenews)
// and, if it renews, treats the code as live.

/** How many list amounts one check prices. */
const MAX_PRICED_AMOUNTS = 8;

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
  caller: AuthedUser | { address: LimitSubject },
  body: Record<string, unknown>,
  fnName: string,
): Promise<Response> {
  const anonymous = "address" in caller;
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

  const take = await limitTake(admin, "partner_code_checks_per_session", anonymous ? caller.address : limitSubjectId(caller.id));
  if (take.status === "failed") return json({ ok: false, error: take.error }, 500);
  if (take.status === "refused") {
    console.warn(`[${fnName}] limit partner_code_checks_per_session hit by ${anonymous ? `address ${caller.address}` : `account ${caller.id}`}`);
    return limitRefusal(take.retryAt);
  }

  let result: PartnerCodeCheck;
  try {
    result = await checkPartnerCode(admin, { code: raw, payerId: anonymous ? null : caller.id, placeId: (placeId as string | null) ?? null });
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

/** The check at a door with no sign-in: the caller is a keyed hash of the
 *  address the edge saw, and a caller with no address is refused (400
 *  address_unknown) before the flag or the body is read. The door passes only
 *  the typed code, the list amounts and, when it has one, its place; never
 *  its whole body, so `probe` is not answered here. */
export async function answerAnonymousPartnerCodeCheck(
  req: Request,
  ctx: { env: EFEnv; admin: SupabaseClient },
  input: { code: unknown; list_cents: unknown; place_id?: unknown },
  fnName: string,
): Promise<Response> {
  const address = await callerLimitSubject(req, ctx.env, null);
  if (!address) return json({ ok: false, code: "address_unknown", error: "The code could not be checked" }, 400);
  const body: Record<string, unknown> = { code: input.code, list_cents: input.list_cents };
  if ("place_id" in input) body.place_id = input.place_id;
  return await answerPartnerCodeCheck(ctx.admin, { address }, body, fnName);
}

function limitRefusal(retryAt: string | null): Response {
  const { en, es } = PARTNER_CODE_SENTENCES.limit;
  return json({ ok: false, code: "limit", retry_at: retryAt, error: en, message: { en, es } }, 429);
}

function refusal(word: PartnerCodeRefusal): Response {
  return json(partnerCodeRefusalBody(word));
}

/** A refused code's answer body, the same one the check functions send. */
function partnerCodeRefusalBody(word: PartnerCodeRefusal | PartnerCodesOff): Record<string, unknown> {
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
// up to the minor unit: floor((list × 20 + 50) / 100). The charge is list −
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
  input: { raw: unknown; payerId: string | null; placeId?: string | null },
  now: number = Date.now(),
): Promise<StartPartnerCode> {
  if (!partnerCodeSent(input.raw)) return { status: "none" };
  if (!(await flagOn(admin, "genesis_partners"))) return { status: "not_available" };
  const check = await checkPartnerCode(admin, { code: input.raw, payerId: input.payerId, placeId: input.placeId ?? null }, now);
  return check.status === "ok" ? { status: "ok", code: check.code } : { status: check.status };
}

/** PARTNER_DISCOUNT_PERCENT of a list amount in minor units, rounded half
 *  up. 12000 → 2400, 1000 → 200, 49313 → 9863. Pure. */
export function partnerDiscountCents(listCents: number): number {
  if (!Number.isSafeInteger(listCents) || listCents <= 0) return 0;
  return Math.floor((listCents * PARTNER_DISCOUNT_PERCENT + 50) / 100);
}

/** What one payment costs with a code (or without one: discount 0). */
type PartnerPrice = {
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

// ── A partner makes their code (MESITA-5743, MESITA-6280) ─────────────────
//
// consumer-partner-code-create. Any guest makes one, choosing it
// (MESITA-6740, Pato 2026-12-11: "3-6 letters, unique, no spaces, only
// letters ... enable users to write them and check if those already exist"):
// chosenPartnerCode keeps 3 to 6 ASCII letters in capitals, else 400
// bad_code. { check: true } only reads whether the code is free. The guest
// joins the program on the way (ensurePartner), with no bank account and no
// Stripe needed: what the code earns is kept until it can be paid
// (commission.ts, MESITA-7132). A guest who left the program answers partner_deactivated.
// One live code per partner: a partner with a live code answers
// has_active_code, and so does one whose code is in its renewal grace and
// renews (MESITA-5934). A code is unique across Mesita for ever: a chosen
// code's 23505 answers code_taken. An app that sends no code gets one drawn
// (generatePartnerCode); a drawn code that is taken is drawn again, and after
// CREATE_TRIES it answers busy. A 23P01 (another create won, or the last
// code's end is a moment ahead on the database's clock) is read again and
// never retried. The code works for PARTNER_CODE_MONTHS from its creation.
// No limit slot: the check reads one row, and one live code per partner
// bounds the writes. Behind genesis_partners: off, 404 not_available before
// any read. Older codes (4 to 15 letters and digits) keep working and
// renewing.

/** When a code created at `now` expires: the same instant PARTNER_CODE_MONTHS
 *  calendar months later, in UTC. Pure. */
export function partnerCodeExpiry(now: number): string {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() + PARTNER_CODE_MONTHS);
  return d.toISOString();
}

/** How many codes a create draws before it answers busy. */
export const CREATE_TRIES = 5;

type CreateRefusal = "has_active_code" | "partner_deactivated" | "try_again" | "busy" | "code_taken" | "bad_code";

/** The sentences the server sends with a refusal (the app prints its own). */
const PARTNER_CODE_CREATE_SENTENCES: Record<CreateRefusal, { en: string; es: string }> = {
  try_again: {
    en: "Your previous code is still ending. Try again in a minute",
    es: "Tu código anterior aún está terminando. Intenta de nuevo en un minuto",
  },
  busy: { en: "Couldn't make your code right now. Try again", es: "No pudimos crear tu código ahora. Intenta de nuevo" },
  has_active_code: { en: "You already have a code", es: "Ya tienes un código" },
  code_taken: { en: "That code is taken. Try another", es: "Ese código ya existe. Prueba otro" },
  bad_code: { en: "Use 3 to 6 letters, no numbers or spaces", es: "Usa de 3 a 6 letras, sin números ni espacios" },
  partner_deactivated: { en: "This account is no longer an influencer", es: "Esta cuenta ya no es influencer" },
};

function createRefusal(word: CreateRefusal, status: number, extra: Record<string, unknown> = {}): Response {
  const { en, es } = PARTNER_CODE_CREATE_SENTENCES[word];
  return json({ ok: false, code: word, ...extra, error: en, message: { en, es } }, status);
}

/** consumer-partner-code-create's whole reply, after its door.
 *  Body: { code?: string, check?: true }
 *    code   the influencer's choice, 3 to 6 letters (MESITA-6740); missing
 *           or blank, a code is drawn (apps from before MESITA-6740)
 *    check  only answer whether `code` is free; writes nothing
 *
 *  200 { ok: true, code, available: boolean }                  a check
 *  400 { ok: false, code: "bad_code", error, message }         not 3 to 6 letters
 *  409 { ok: false, code: "code_taken", error, message }       someone holds or ever held it
 *
 *  200 { ok: true, partner_code: { code, status: "active", created_at, expires_at, ended_at: null } }
 *  404 { ok: false, code: "not_available", error }            genesis_partners off
 *  409 { ok: false, code: "has_active_code", partner_code, error, message }   partner_code never null
 *  409 { ok: false, code: "partner_deactivated", error, message }
 *  409 { ok: false, code: "try_again", error, message }   the database still holds the last code live
 *  409 { ok: false, code: "no_profile", error }           the guest has no consumers row yet
 *  503 { ok: false, code: "busy", error, message }        CREATE_TRIES drawn codes were all taken
 *  500 { ok: false, error } */
export async function createPartnerCode(
  admin: SupabaseClient,
  user: AuthedUser,
  body: Record<string, unknown>,
  now: number = Date.now(),
  generate: () => string = generatePartnerCode,
): Promise<Response> {
  if (!(await flagOn(admin, "genesis_partners"))) return partnersNotAvailable();

  const typed = typeof body.code === "string" && body.code.trim() !== "" ? body.code : null;
  const chosen = typed === null ? null : chosenPartnerCode(typed);
  if (typed !== null && chosen === null) return createRefusal("bad_code", 400);
  if (body.check === true && chosen === null) return createRefusal("bad_code", 400);

  try {
    if (body.check === true && chosen !== null) return json({ ok: true, code: chosen, available: !(await partnerCodeExists(admin, chosen)) });

    const partner = await ensurePartner(admin, user.id);
    if (partner === "no_profile") return partnerNoProfile();
    if (partner.deactivated_at) return createRefusal("partner_deactivated", 409);

    // A code in its renewal grace that renews reads active: its partner keeps
    // it and cannot make a second one that would cost the renewal (MESITA-5934).
    const current = await readPartnerCodeView(admin, partner.id, now);
    if (current?.status === "active") return createRefusal("has_active_code", 409, { partner_code: current });

    if (chosen !== null) {
      const made = await insertPartnerCode(admin, { partnerId: partner.id, code: chosen, expiresAt: partnerCodeExpiry(now) });
      if (made.status === "taken") return createRefusal("code_taken", 409);
      if (made.status === "has_active_code") {
        const live = await readPartnerCodeView(admin, partner.id, now);
        if (live?.status === "active") return createRefusal("has_active_code", 409, { partner_code: live });
        return createRefusal("try_again", 409);
      }
      console.log("partner_code_created", JSON.stringify({ partner_id: partner.id, code: made.row.code, chosen: true }));
      return json({ ok: true, partner_code: partnerCodeView([made.row], now) });
    }

    for (let i = 0; i < CREATE_TRIES; i++) {
      const made = await insertPartnerCode(admin, { partnerId: partner.id, code: generate(), expiresAt: partnerCodeExpiry(now) });
      if (made.status === "taken") continue;
      if (made.status === "has_active_code") {
        // Read again: a live one is answered with its code; else the guest
        // is told to try again, never "you have a code" with no code.
        const live = await readPartnerCodeView(admin, partner.id, now);
        if (live?.status === "active") return createRefusal("has_active_code", 409, { partner_code: live });
        return createRefusal("try_again", 409);
      }
      console.log("partner_code_created", JSON.stringify({ partner_id: partner.id, code: made.row.code }));
      return json({ ok: true, partner_code: partnerCodeView([made.row], now) });
    }
    console.warn("partner_code_busy", JSON.stringify({ partner_id: partner.id, tries: CREATE_TRIES }));
    return createRefusal("busy", 503);
  } catch (err) {
    console.error(`[consumer-partner-code-create] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "The code could not be created" }, 500);
  }
}

/** Whether any partner holds or ever held this stored code: a code is
 *  Mesita's only once, for ever (partner_codes.code is unique). */
async function partnerCodeExists(admin: SupabaseClient, code: string): Promise<boolean> {
  const { data, error } = await admin.from("partner_codes").select("code").eq("code", code).maybeSingle();
  if (error) throw new Error(`partner_codes: ${error.message}`);
  return data !== null;
}
