import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";

import { EdgeError, callEdge } from "@/lib/edge";

// A PARTNER CODE AT THE CHECKOUTS (MESITA-6289, the web's lib/api/
// partner-code.ts and PartnerCodeField; docs/referrals/README.md). Add a place and
// the Upgrade page take an optional code. consumer-partner-code-check:
//   { probe: true }              whether codes are on (404 not_available off)
//   { code, list_cents, place_id? }
//                                ok with the server's charge for each list
//                                amount, or not_found · expired · own_code ·
//                                limit with the sentence in { en, es }.
// The starts check the code again and price the payment; the discounted
// total on screen is the server's own charge, never computed here.
//
// A SAVED CODE (MESITA-6554): the place's owner reads the place's saved code
// in consumer-premier-refill-get (`saved_code`); the field starts with it and
// checks it like a typed one, so the owner never types it twice. A valid code
// the owner pays with is saved by the start itself. A cleared field keeps Pay
// off (the server would apply the saved code the screen no longer shows): the
// Business Console's Remove is where a saved code goes away. A saved code that
// no longer checks ok never reaches here (getBoost answers null) and the start
// skips it, so the owner pays the list price the empty field shows.

const CHECK = "consumer-partner-code-check";
// A visitor with no account (Create a place, MESITA-6761) checks a code at the
// anonymous door: { partner_code, list_cents } answers as the check does, and
// its pricing read says whether codes are on.
const VISITOR_CHECK = "consumer-place-create-anonymous-get";

export type PartnerCodeRefusal = "not_found" | "expired" | "own_code" | "limit" | "partner_codes_off" | "code_first_only";
export type PartnerSentence = { en: string; es: string };

export type PartnerCodeAnswer =
  | { status: "ok"; code: string; discountPercent: number; prices: ReadonlyMap<number, number> }
  | { status: PartnerCodeRefusal; message: PartnerSentence | null }
  | { status: "error" };

// MESITA-6698: code_first_only, a code on a place that already paid for Premier.
const REFUSALS: ReadonlySet<string> = new Set(["not_found", "expired", "own_code", "limit", "partner_codes_off", "code_first_only"]);
const CODE_SHAPE = /^[A-Za-z0-9]{3,15}$/;

/** Could the typed text be a code at all (3 to 15 letters and digits)? */
export function couldBeCode(raw: string): boolean {
  return CODE_SHAPE.test(raw.trim());
}

/** The typed code as stored: trimmed, ASCII capitals. */
export function normalizeTypedCode(raw: string): string {
  return raw.trim().replace(/[a-z]/g, (c) => c.toUpperCase());
}

function sentenceOf(body: Record<string, unknown> | null | undefined): PartnerSentence | null {
  const m = body?.message;
  if (m && typeof m === "object") {
    const { en, es } = m as Record<string, unknown>;
    if (typeof en === "string" && typeof es === "string") return { en, es };
  }
  return null;
}

/** A start's refusal of the code itself (code_not_found reads not_found),
 *  else null: a start's own not_found carries no sentence. */
export function partnerStartRefusal(code: string | null | undefined, message: PartnerSentence | null): { status: PartnerCodeRefusal; message: PartnerSentence } | null {
  const word = code === "code_not_found" ? "not_found" : code;
  if (!word || !REFUSALS.has(word) || !message) return null;
  return { status: word as PartnerCodeRefusal, message };
}

export function partnerRefusalOf(err: unknown): { status: PartnerCodeRefusal; message: PartnerSentence } | null {
  if (!(err instanceof EdgeError)) return null;
  return partnerStartRefusal(err.code, sentenceOf(err.body));
}

async function codesOn(visitor: boolean): Promise<boolean> {
  try {
    if (visitor) {
      const res = await callEdge(VISITOR_CHECK, {}, z.object({ partner_codes: z.boolean().catch(false) }), { noAccount: true });
      return res.partner_codes;
    }
    const res = await callEdge(CHECK, { probe: true }, z.object({ on: z.boolean().catch(false) }));
    return res.on;
  } catch {
    return false;
  }
}

async function checkCode(code: string, listCents: readonly number[], placeId: string | null, visitor: boolean): Promise<PartnerCodeAnswer> {
  try {
    const res = await callEdge(
      visitor ? VISITOR_CHECK : CHECK,
      visitor ? { partner_code: code, list_cents: listCents } : { code, list_cents: listCents, ...(placeId ? { place_id: placeId } : {}) },
      z.object({
        partner_code: z.string(),
        discount_percent: z.number().int().positive().lt(100),
        prices: z.array(z.object({ list_cents: z.number().int(), charge_cents: z.number().int().nonnegative() })),
      }),
      { noAccount: visitor },
    );
    const prices = new Map(res.prices.filter((p) => p.charge_cents <= p.list_cents).map((p) => [p.list_cents, p.charge_cents]));
    if (!listCents.every((c) => prices.has(c))) return { status: "error" };
    return { status: "ok", code: res.partner_code, discountPercent: res.discount_percent, prices };
  } catch (err) {
    if (err instanceof EdgeError && REFUSALS.has(err.code)) {
      return { status: err.code as PartnerCodeRefusal, message: sentenceOf(err.body) };
    }
    return { status: "error" };
  }
}

const CHECK_AFTER_MS = 600;

// A CODE FROM A REFERRALS LINK (MESITA-6283): mesita.ai/r/<CODE> opens Add a
// place with ?code= (@/features/auth links.ts). The screen holds it here, in
// memory, for this run of the app: the next checkout field that opens, Add
// a place's or the Upgrade page's, starts with it typed, and checks it as a
// typed code. Nothing is stored on the phone.
let heldCode: string | null = null;

/** Keep a code from a link for the next checkout field (already normalized). */
export function holdReferralCode(code: string | null | undefined): void {
  const typed = code ? normalizeTypedCode(code) : "";
  if (couldBeCode(typed)) heldCode = typed;
}

export type PartnerCode = {
  on: boolean;
  text: string;
  setText: (text: string) => void;
  checkNow: () => void;
  checking: boolean;
  /** The answer for the text as typed now, or null. */
  answer: PartnerCodeAnswer | null;
  applied: { code: string; discountPercent: number } | null;
  /** A typed code is not good yet: Pay stays off. */
  blocking: boolean;
  /** The text is the place's saved code, untouched (MESITA-6554). */
  fromSaved: boolean;
  /** The field was cleared while the place has a saved code. */
  savedCleared: boolean;
  /** What a list amount charges with the applied code: the server's figure. */
  charge: (listCents: number) => number;
  refuse: (status: PartnerCodeRefusal, message: PartnerSentence | null) => void;
};

/** The field's state for one checkout. `enabled`: the screen sells now.
 *  `listCents`: every list amount the screen can charge. */
export function usePartnerCode({ enabled, placeId = null, listCents, savedCode = null, visitor = false }: {
  enabled: boolean;
  placeId?: string | null;
  listCents: readonly number[];
  /** The place's saved code (MESITA-6554): the field starts with it, checked
   *  as a typed code, until the guest types. */
  savedCode?: string | null;
  /** No account: the code is checked at the anonymous door (MESITA-6761). */
  visitor?: boolean;
}): PartnerCode {
  const [on, setOn] = useState(false);
  const [typedText, setTextRaw] = useState(() => heldCode ?? "");
  const [touched, setTouched] = useState(false);
  // The saved code arrives with the read: until the guest types, an empty
  // field shows it.
  const seeded = !touched && savedCode && couldBeCode(savedCode) ? normalizeTypedCode(savedCode) : null;
  const text = !touched && typedText === "" && seeded ? seeded : typedText;
  const [checked, setChecked] = useState<{ code: string; amounts: string; answer: PartnerCodeAnswer } | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const seq = useRef(0);
  const amounts = [...new Set(listCents.filter((n) => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b).join(",");
  const code = normalizeTypedCode(text);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void codesOn(visitor).then((yes) => {
      if (live) setOn(yes);
    });
    return () => {
      live = false;
    };
  }, [enabled, visitor]);

  const check = useCallback(
    (typed: string) => {
      if (!couldBeCode(typed)) return;
      const mine = ++seq.current;
      setChecking(typed);
      const cents = amounts ? amounts.split(",").map(Number) : [];
      void checkCode(typed, cents, placeId, visitor).then((answer) => {
        if (seq.current !== mine) return;
        setChecking(null);
        setChecked({ code: typed, amounts, answer });
      });
    },
    [amounts, placeId, visitor],
  );

  // A pause in typing asks once per code (and again for new amounts); a
  // failed check or a limit is asked again only when the guest leaves the
  // field, so nothing loops.
  const answered = checked !== null && checked.code === code && (checked.answer.status !== "ok" || checked.amounts === amounts);
  const stands = answered && checked.answer.status !== "error" && checked.answer.status !== "limit";
  useEffect(() => {
    if (!on || !couldBeCode(code) || answered || checking === code) return;
    const timer = setTimeout(() => check(code), CHECK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [on, code, answered, checking, check]);

  const answer = checked?.code === code ? checked.answer : null;
  const ok = on && code && answer?.status === "ok" && checked?.amounts === amounts ? answer : null;
  return {
    on,
    text,
    fromSaved: seeded !== null && code === seeded,
    setText: (next) => {
      setTouched(true);
      setTextRaw(next.replace(/[a-z]/g, (c) => c.toUpperCase()));
      if (!normalizeTypedCode(next)) {
        seq.current += 1;
        setChecking(null);
        setChecked(null);
      }
    },
    checkNow: () => {
      if (!code || checking === code) return;
      if (!couldBeCode(code)) {
        seq.current += 1;
        setChecked({ code, amounts, answer: { status: "not_found", message: null } });
        return;
      }
      if (!stands) check(code);
    },
    checking: checking !== null && checking === code,
    answer,
    applied: ok ? { code: ok.code, discountPercent: ok.discountPercent } : null,
    // A cleared field with a saved code: the start would apply the saved one
    // the screen no longer shows, so Pay waits for a code.
    blocking: on && ((code !== "" && ok === null) || (code === "" && !!savedCode)),
    savedCleared: on && code === "" && !!savedCode,
    charge: (list) => (ok ? (ok.prices.get(list) ?? list) : list),
    refuse: (status, message) => {
      seq.current += 1;
      setChecking(null);
      setChecked({ code, amounts, answer: { status, message } });
    },
  };
}
