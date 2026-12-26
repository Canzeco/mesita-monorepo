// A partner makes their code: consumer-partner-code-create's rules, and the
// generator of a drawn code. The typed shapes and the check are code.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { insertPartnerCode } from "./admin.ts";
import { chosenPartnerCode } from "./code.ts";
import { PARTNER_CODE_MONTHS } from "./code-life.ts";
import { ensurePartner, partnerNoProfile } from "./join.ts";
import { partnerCodeView, partnersNotAvailable, readPartnerCodeView } from "./reads.ts";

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
