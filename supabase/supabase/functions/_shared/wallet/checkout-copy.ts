// _shared/wallet/checkout-copy.ts — the two legal lines on Buy Credits
// (MESITA-5600, Genesis B6): the no-refund statement and the invoice line,
// each in English and Spanish, stored under money_config.checkout_copy.
// Beside them (MESITA-5649) sits `staff_refund`: the sentence a place's owner
// reads where a refund of a voucher purchase would be, on the Business
// Console's voucher row and as the 403 `staff_only` refusal. The guest's
// offer never carries it (guestCheckoutCopy).
//
// The wording is the lawyer's to change (MESITA-3274), so it is data: the
// admin console saves it through the `checkout_copy` config section and the
// offer read carries it to the page and the ticket. A leaf with no imports:
// the section module validates with it and the wallet's reader reads with it.
//
// READ never refuses: a line that is missing, not text, empty or over-long
// reads its default, so the checkout always has a sentence to print.
// WRITE never coerces: validateCheckoutCopyChanges refuses the same values.

export const CHECKOUT_COPY_LINES = ["no_refund", "invoice", "staff_refund"] as const;
export type CheckoutCopyLine = (typeof CHECKOUT_COPY_LINES)[number];
export const CHECKOUT_COPY_LANGS = ["en", "es"] as const;
export type CheckoutCopyLang = (typeof CHECKOUT_COPY_LANGS)[number];

export type CheckoutCopy = Record<CheckoutCopyLine, Record<CheckoutCopyLang, string>>;

/** One line on the page: at least one character, at most this many. */
export const CHECKOUT_COPY_MAX_CHARS = 300;

/** Today's wording. The invoice line is the spec's (B6); the no-refund line
 *  is the plain statement until the lawyer's arrives. */
export const CHECKOUT_COPY_DEFAULTS: CheckoutCopy = {
  no_refund: {
    en: "Credits are not refundable.",
    es: "Los créditos no son reembolsables.",
  },
  invoice: {
    en: "Need an invoice? Ask the restaurant directly.",
    es: "¿Necesitas factura? Pídela directamente al restaurante.",
  },
  staff_refund: {
    en: "Voucher purchases are not refunded. If a charge was a mistake, write to Mesita.",
    es: "Las compras de vouchers no se reembolsan. Si un cargo fue un error, escribe a Mesita.",
  },
};

/** The two lines a guest reads at checkout and on the ticket. */
export type GuestCheckoutCopy = Pick<CheckoutCopy, "no_refund" | "invoice">;

/** What the guest's offer carries: the owner's line stays out of it. Pure. */
export function guestCheckoutCopy(copy: CheckoutCopy): GuestCheckoutCopy {
  return { no_refund: copy.no_refund, invoice: copy.invoice };
}

/** The language a caller asked for: `lang` when it names one ("es", "es-MX"),
 *  else the first language of Accept-Language, else English. Pure. */
export function checkoutCopyLang(lang: unknown, acceptLanguage?: string | null): CheckoutCopyLang {
  for (const v of [lang, (acceptLanguage ?? "").split(",")[0]]) {
    if (typeof v !== "string") continue;
    const tag = v.trim().toLowerCase().split(/[-_;]/)[0];
    if ((CHECKOUT_COPY_LANGS as readonly string[]).includes(tag)) return tag as CheckoutCopyLang;
  }
  return "en";
}

/** A C0 control character (tab and the line breaks among them), DEL, or one
 *  of Unicode's two line separators. */
function isBreakOrControl(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return c <= 0x1f || c === 0x7f || c === 0x2028 || c === 0x2029;
}

/** Why a value cannot be a line, or null when it can. Counts characters the
 *  way a reader does (code points), after trimming. */
function lineProblem(v: unknown): string | null {
  if (typeof v !== "string") return "must be text";
  const text = v.trim();
  if (text.length === 0) return "must not be empty";
  if ([...text].length > CHECKOUT_COPY_MAX_CHARS) return `must be at most ${CHECKOUT_COPY_MAX_CHARS} characters`;
  // One line each: a break would be the page's layout decided in a config box.
  if ([...text].some(isBreakOrControl)) return "must be one line, with no line breaks or control characters";
  return null;
}

const asObject = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};

/** The stored copy as every reader sees it: each line in each language, its
 *  default where nothing usable is stored. */
export function checkoutCopyFrom(raw: unknown): CheckoutCopy {
  const o = asObject(raw);
  const out = structuredClone(CHECKOUT_COPY_DEFAULTS);
  for (const line of CHECKOUT_COPY_LINES) {
    const stored = asObject(o[line]);
    for (const lang of CHECKOUT_COPY_LANGS) {
      const v = stored[lang];
      if (lineProblem(v) === null) out[line][lang] = (v as string).trim();
    }
  }
  return out;
}

export type CheckoutCopyChanges =
  | { ok: true; changes: Partial<Record<CheckoutCopyLine, Partial<Record<CheckoutCopyLang, string>>>> }
  | { ok: false; error: string };

/** The lines a save sent, checked and trimmed. Pure. Refuses, never coerces:
 *  one bad line refuses the whole save. A line or language this section does
 *  not own is ignored, sent or not. */
export function validateCheckoutCopyChanges(sent: unknown): CheckoutCopyChanges {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) {
    return { ok: false, error: "config must be an object of no_refund, invoice and staff_refund, each { en, es }" };
  }
  const o = sent as Record<string, unknown>;
  const changes: Partial<Record<CheckoutCopyLine, Partial<Record<CheckoutCopyLang, string>>>> = {};
  for (const line of CHECKOUT_COPY_LINES) {
    if (!Object.hasOwn(o, line)) continue;
    const langs = o[line];
    if (!langs || typeof langs !== "object" || Array.isArray(langs)) {
      return { ok: false, error: `${line} must be an object of en and es` };
    }
    const l = langs as Record<string, unknown>;
    for (const lang of CHECKOUT_COPY_LANGS) {
      if (!Object.hasOwn(l, lang)) continue;
      const problem = lineProblem(l[lang]);
      if (problem) return { ok: false, error: `${line}.${lang} ${problem}` };
      (changes[line] ??= {})[lang] = (l[lang] as string).trim();
    }
  }
  return { ok: true, changes };
}

/** The stored copy with a save's lines laid over it: what the write persists.
 *  Only usable stored lines are kept, so a hand-edited bad value is not
 *  written back. A line never saved stays absent and keeps reading its default
 *  (a later change of the default reaches it). */
export function mergeCheckoutCopy(
  storedRaw: unknown,
  changes: Partial<Record<CheckoutCopyLine, Partial<Record<CheckoutCopyLang, string>>>>,
): Partial<Record<CheckoutCopyLine, Partial<Record<CheckoutCopyLang, string>>>> {
  const o = asObject(storedRaw);
  const next: Partial<Record<CheckoutCopyLine, Partial<Record<CheckoutCopyLang, string>>>> = {};
  for (const line of CHECKOUT_COPY_LINES) {
    const stored = asObject(o[line]);
    for (const lang of CHECKOUT_COPY_LANGS) {
      const v = changes[line]?.[lang] ?? (lineProblem(stored[lang]) === null ? (stored[lang] as string).trim() : undefined);
      if (v !== undefined) (next[line] ??= {})[lang] = v;
    }
  }
  return next;
}
