// The credit request questionnaire (MESITA-5598, Genesis A3): the questions a
// place answers with each credit line request, and the one check of its
// answers. No external KYC provider: Stripe Connect verifies identity, the
// business and the bank account; these are Mesita's own questions.
//
// THE LIST IS EDITED HERE AND ONLY HERE. business-payments-get sends it to
// the request dialog, business-credit-line-request checks a new request's
// answers against it, and each request stores what was asked next to what
// was answered (place_credit_lines.questionnaire), so a request sent before
// an edit still reads as it was sent. A stored questionnaire is frozen with
// the other signed terms (trigger place_credit_lines_guard).
//
// MESITA-5651: every request carries its answers (none is refused); a retry
// of a stored request is compared with what was stored, never with today's
// list (sameAnswers); and the sales ranges read in the place's currency
// (creditQuestionnaire; credit-lines.ts' creditQuestions names the currency).
//
// To edit: change a label, a limit, the options or the sales ranges below;
// add or remove a question. Never reuse a key for a different question: the
// key is what pre-fills the next request from the last one.
//
// This module imports nothing: web-business's test reads it from source.

export type Question =
  /** One line of text; `max` is the most characters after trimming. */
  | { key: string; label: string; kind: "text"; max: number; hint?: string }
  /** A whole number from `min` to `max`. */
  | { key: string; label: string; kind: "integer"; min: number; max: number; hint?: string }
  /** One of `options`, by its value. */
  | { key: string; label: string; kind: "choice"; options: readonly { value: string; label: string }[]; hint?: string }
  /** Yes or no. */
  | { key: string; label: string; kind: "boolean"; hint?: string };

/** The monthly sales ranges, in whole units of the place's currency: the
 *  same numbers for every place, each read with its own currency in front. */
const SALES_RANGES: readonly { value: string; from: number | null; to: number | null }[] = [
  { value: "under_100k", from: null, to: 100_000 },
  { value: "100k_500k", from: 100_000, to: 500_000 },
  { value: "500k_1m", from: 500_000, to: 1_000_000 },
  { value: "1m_5m", from: 1_000_000, to: 5_000_000 },
  { value: "over_5m", from: 5_000_000, to: null },
];

/** The list as one place reads it. `money` writes a whole amount in the
 *  place's currency ("MX$100,000", "US$100,000"); credit-lines.ts'
 *  creditQuestions passes the one money format for a currency code. */
export function creditQuestionnaire(money: (wholeUnits: number) => string): readonly Question[] {
  const range = (r: (typeof SALES_RANGES)[number]): string => {
    if (r.from === null) return `Under ${money(r.to ?? 0)}`;
    if (r.to === null) return `Over ${money(r.from)}`;
    return `${money(r.from)} to ${money(r.to)}`;
  };
  return [
    { key: "legal_name", label: "Legal name of the business", kind: "text", max: 200 },
    { key: "tax_id", label: "Tax ID (RFC)", kind: "text", max: 20 },
    { key: "years_operating", label: "Years in operation", kind: "integer", min: 0, max: 200 },
    { key: "locations", label: "Number of locations", kind: "integer", min: 1, max: 10_000 },
    {
      key: "monthly_sales",
      label: "Average monthly sales",
      kind: "choice",
      options: SALES_RANGES.map((r) => ({ value: r.value, label: range(r) })),
    },
    {
      key: "average_bill",
      label: "Average bill per table",
      kind: "integer",
      min: 1,
      max: 10_000_000,
      hint: "In your currency, no cents",
    },
    { key: "issues_invoices", label: "Does the business issue invoices (CFDI)?", kind: "boolean" },
    { key: "signer", label: "Name and role of the person signing", kind: "text", max: 120 },
    { key: "contact_phone", label: "Contact phone, preferably WhatsApp", kind: "text", max: 30 },
    { key: "use_of_line", label: "What the credit line will be used for, in one sentence", kind: "text", max: 300 },
  ];
}

/** The list as a place that sells in MXN reads it: the default of the check
 *  and the pre-fill, and what a test reads. A door always passes the place's
 *  own list. credit-questionnaire.test.ts pins it equal to
 *  creditQuestions("MXN"), so this prefix never drifts from the money format. */
export const CREDIT_QUESTIONNAIRE: readonly Question[] = creditQuestionnaire((n) => `MX$${n.toLocaleString("en-US")}`);

export type AnswerValue = string | number | boolean;

/** One stored answer: the question as it was asked, the value, and the value
 *  as a person reads it ("Yes", "MX$100,000 to MX$500,000"). */
export type StoredAnswer = { key: string; label: string; value: AnswerValue; display: string };

/** place_credit_lines.questionnaire: every question of the day, in order. */
export type StoredQuestionnaire = StoredAnswer[];

export type QuestionnaireReason =
  | "not_an_object"
  | "unknown_question"
  | "missing"
  | "wrong_type"
  | "empty"
  | "too_long"
  | "out_of_range"
  | "not_an_option";

export type QuestionnaireError = {
  ok: false;
  code: "bad_questionnaire";
  /** The question's key; null when the answers are not an object. */
  field: string | null;
  reason: QuestionnaireReason;
  error: string;
};

const refuse = (field: string | null, reason: QuestionnaireReason, error: string): QuestionnaireError =>
  ({ ok: false, code: "bad_questionnaire", field, reason, error });

/** Control characters, line breaks included: every answer is one line. */
// deno-lint-ignore no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function checkOne(q: Question, raw: unknown): StoredAnswer | QuestionnaireError {
  const stored = (value: AnswerValue, display: string): StoredAnswer => ({ key: q.key, label: q.label, value, display });
  if (raw === undefined || raw === null) return refuse(q.key, "missing", `Answer "${q.label}"`);
  if (q.kind === "text") {
    if (typeof raw !== "string") return refuse(q.key, "wrong_type", `"${q.label}" must be text`);
    const text = raw.trim();
    if (!text) return refuse(q.key, "empty", `Answer "${q.label}"`);
    // Counted in characters, as the dialog's input counts them. A character
    // is at most two UTF-16 units, so a text over twice the limit is refused
    // on its length alone, without being expanded (MESITA-5651).
    if (text.length > q.max * 2 || [...text].length > q.max) return refuse(q.key, "too_long", `"${q.label}" can have at most ${q.max} characters`);
    if (CONTROL.test(text)) return refuse(q.key, "wrong_type", `"${q.label}" must be one line of text`);
    return stored(text, text);
  }
  if (q.kind === "integer") {
    if (typeof raw !== "number" || !Number.isInteger(raw)) return refuse(q.key, "wrong_type", `"${q.label}" must be a whole number`);
    if (raw < q.min || raw > q.max) return refuse(q.key, "out_of_range", `"${q.label}" must be between ${q.min} and ${q.max}`);
    return stored(raw, String(raw));
  }
  if (q.kind === "boolean") {
    if (typeof raw !== "boolean") return refuse(q.key, "wrong_type", `"${q.label}" must be yes or no`);
    return stored(raw, raw ? "Yes" : "No");
  }
  if (typeof raw !== "string") return refuse(q.key, "wrong_type", `Pick one option for "${q.label}"`);
  const option = q.options.find((o) => o.value === raw);
  if (!option) return refuse(q.key, "not_an_option", `Pick one option for "${q.label}"`);
  return stored(option.value, option.label);
}

/** The answers a new request carries, checked against the list: an object
 *  with one answer per question and nothing else. A request with none is
 *  refused (MESITA-5651). The first problem, in the list's order, is the one
 *  answered (unknown keys first). */
export function checkQuestionnaire(
  raw: unknown,
  questions: readonly Question[] = CREDIT_QUESTIONNAIRE,
): { ok: true; questionnaire: StoredQuestionnaire } | QuestionnaireError {
  if (raw === undefined || raw === null) {
    return refuse(null, "missing", "Answer the questions to send the request. Reload the page if you see none");
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return refuse(null, "not_an_object", "questionnaire must be an object of answers by question key");
  }
  const answers = raw as Record<string, unknown>;
  const known = new Set(questions.map((q) => q.key));
  const unknown = Object.keys(answers).find((k) => !known.has(k));
  if (unknown !== undefined) {
    return refuse(unknown.slice(0, 60), "unknown_question", "The questions changed. Reload the page and answer again");
  }
  const questionnaire: StoredQuestionnaire = [];
  for (const q of questions) {
    const one = checkOne(q, Object.hasOwn(answers, q.key) ? answers[q.key] : undefined);
    if ("ok" in one) return one;
    questionnaire.push(one);
  }
  return { ok: true, questionnaire };
}

/** Whether a request's answers, as its body carried them, are the ones a
 *  stored request holds (the request_id replay): the same keys with the same
 *  values, text trimmed as the check stores it. Today's list is not read, so
 *  a retry of a request stored before an edit of the list still answers its
 *  stored line (MESITA-5651). None against none is the same: a line stored
 *  before the answers were required. */
export function sameAnswers(stored: StoredQuestionnaire | null, raw: unknown): boolean {
  if (raw === undefined || raw === null) return stored === null;
  if (stored === null || typeof raw !== "object" || Array.isArray(raw)) return false;
  const answers = raw as Record<string, unknown>;
  if (Object.keys(answers).length !== stored.length) return false;
  return stored.every((a) => {
    if (!Object.hasOwn(answers, a.key)) return false;
    const sent = answers[a.key];
    return (typeof sent === "string" ? sent.trim() : sent) === a.value;
  });
}

/** What place_credit_lines.questionnaire holds, read back; null when the
 *  line has none or the value is not the stored shape. */
export function storedQuestionnaire(raw: unknown): StoredQuestionnaire | null {
  if (!Array.isArray(raw)) return null;
  const out: StoredQuestionnaire = [];
  for (const item of raw) {
    const a = (item ?? {}) as Partial<StoredAnswer>;
    if (typeof a.key !== "string" || !["string", "number", "boolean"].includes(typeof a.value)) return null;
    out.push({
      key: a.key,
      label: typeof a.label === "string" ? a.label : a.key,
      value: a.value as AnswerValue,
      display: typeof a.display === "string" ? a.display : String(a.value),
    });
  }
  return out;
}

/** The last answers as the dialog pre-fills them: by key, only the questions
 *  still asked and only the values today's list would accept. */
export function prefillAnswers(
  last: StoredQuestionnaire | null,
  questions: readonly Question[] = CREDIT_QUESTIONNAIRE,
): Record<string, AnswerValue> {
  const out: Record<string, AnswerValue> = {};
  if (!last) return out;
  const byKey = new Map(last.map((a) => [a.key, a.value]));
  for (const q of questions) {
    if (!byKey.has(q.key)) continue;
    const one = checkOne(q, byKey.get(q.key));
    if (!("ok" in one)) out[q.key] = one.value;
  }
  return out;
}
