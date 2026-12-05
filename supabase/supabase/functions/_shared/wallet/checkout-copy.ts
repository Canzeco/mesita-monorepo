// _shared/wallet/checkout-copy.ts — the two legal lines on Buy Credits
// (MESITA-5600, Genesis B6): the no-refund statement and the invoice line,
// each in English and Spanish, stored under money_config.checkout_copy.
// Beside them (MESITA-5649) sits `staff_refund`: the sentence a place's owner
// reads where a refund of a voucher purchase would be, on the Business
// Console's voucher row and as the 403 `staff_only` refusal. And
// `place_no_refund` (MESITA-5670): the line for what a place pays Mesita
// (adding a place, Premier Pro and Max, an upgrade, a renewal), answered by
// consumer-place-create-get and consumer-premier-refill-get. The guest's
// Buy Credits offer carries neither (guestCheckoutCopy).
//
// The wording is the lawyer's to change (MESITA-3274), so it is data: the
// admin console saves it through the `checkout_copy` config section and the
// offer read carries it to the page and the ticket. A leaf with no imports:
// the section module validates with it and the wallet's reader reads with it.
//
// READ never refuses: a line that is missing, not text, empty, over-long or
// holding a character a line may not hold (lineProblem) reads its default, so
// the checkout always has a sentence to print.
// WRITE never coerces: validateCheckoutCopyChanges refuses the same values.

export const CHECKOUT_COPY_LINES = ["no_refund", "invoice", "staff_refund", "place_no_refund"] as const;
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
  // A paid add that fails, or whose place already exists, is refunded in
  // full by the code (refundRow, _shared/places/place-create-payment.ts), so
  // the default speaks only of after the place is added or the plan starts.
  place_no_refund: {
    en: "No refunds once the place is added or the plan starts.",
    es: "No hay reembolsos una vez agregado el lugar o iniciado el plan.",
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

/** A character that breaks the line or sits in it unprinted: a C0 control
 *  (tab and the line breaks among them), DEL, a C1 control (U+0085, the
 *  "next line" break, among them), or one of Unicode's two line separators. */
function isBreakOrControl(c: number): boolean {
  return c <= 0x1f || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029;
}

/** Unicode's format characters (general category Cf): every one is either
 *  unprinted or changes how the text around it prints. */
const FORMAT_CHAR = /^\p{Cf}$/u;

/** A character nobody sees that changes what a reader sees (MESITA-5653,
 *  MESITA-5887): every format character (general category Cf), the tag
 *  block U+E0000 to U+E007F whole (its unassigned points included), and the
 *  Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, which are letters that
 *  print as blank space. The Cf category holds the bidi controls (U+202A to
 *  U+202E, U+2066 to U+2069, the marks U+200E, U+200F and U+061C), which can
 *  print a sentence in another order than it was typed; the zero-width
 *  characters (U+200B to U+200D, U+2060, U+FEFF); the soft hyphen U+00AD; the
 *  invisible operators U+2061 to U+2064; the interlinear annotation marks
 *  U+FFF9 to U+FFFB; and U+180E. The allow-list of format characters a line
 *  may hold is empty: no English or Spanish sentence needs one, so the
 *  sentence that states the refund rule carries none. The zero-width joiner
 *  is among them, so an emoji joined with ZWJ (a family, a profession) is
 *  refused; a single emoji is not. */
function isHiddenOrDirectional(c: number): boolean {
  return FORMAT_CHAR.test(String.fromCodePoint(c)) || (c >= 0xe0000 && c <= 0xe007f) ||
    c === 0x115f || c === 0x1160 || c === 0x3164 || c === 0xffa0;
}

/** The names a refusal gives the characters an admin is likeliest to paste. */
const HIDDEN_NAMES: Record<number, string> = {
  0x00ad: "the soft hyphen",
  0x061c: "the Arabic letter mark",
  0x180e: "the Mongolian vowel separator",
  0x200b: "the zero-width space",
  0x200c: "the zero-width non-joiner",
  0x200d: "the zero-width joiner, which joins emoji: an emoji joined with ZWJ is refused",
  0x200e: "the left-to-right mark",
  0x200f: "the right-to-left mark",
  0x2060: "the word joiner",
  0xfeff: "the zero-width no-break space",
  0x115f: "a Hangul filler",
  0x1160: "a Hangul filler",
  0x3164: "a Hangul filler",
  0xffa0: "a Hangul filler",
};

/** The refusal for one hidden character, naming it by code point. */
function hiddenProblem(c: number): string {
  const point = `U+${c.toString(16).toUpperCase().padStart(4, "0")}`;
  const name = HIDDEN_NAMES[c] ??
    (c >= 0xe0000 && c <= 0xe007f
      ? "a tag character, as in some flag emoji"
      : (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)
      ? "a text-direction control"
      : "an invisible format character");
  return `must not hold invisible or text-direction characters: it holds ${point}, ${name}`;
}

/** Why a value cannot be a line, or null when it can. Counts characters the
 *  way a reader does (code points), after trimming. The trim drops the white
 *  space around the text (a pasted trailing break, a leading byte-order
 *  mark); what is left is refused if it holds any of the characters above. */
function lineProblem(v: unknown): string | null {
  if (typeof v !== "string") return "must be text";
  const text = v.trim();
  if (text.length === 0) return "must not be empty";
  const points = [...text].map((ch) => ch.codePointAt(0) ?? 0);
  if (points.length > CHECKOUT_COPY_MAX_CHARS) return `must be at most ${CHECKOUT_COPY_MAX_CHARS} characters`;
  // One line each: a break would be the page's layout decided in a config box.
  if (points.some(isBreakOrControl)) return "must be one line, with no line breaks or control characters";
  const hidden = points.find(isHiddenOrDirectional);
  if (hidden !== undefined) return hiddenProblem(hidden);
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
    return { ok: false, error: "config must be an object of no_refund, invoice, staff_refund and place_no_refund, each { en, es }" };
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
