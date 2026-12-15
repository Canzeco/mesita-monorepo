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
// (creditQuestionnaire; credit-lines-catalog.ts' creditQuestions names the
// currency).
//
// To edit: change a label, a limit, the options or the sales ranges below;
// add or remove a question. Never reuse a key for a different question: the
// key is what pre-fills the next request from the last one.
//
// MESITA-5955: the list reads in the owner's language (en, es-MX, pt-BR):
// the console sends its language (`lang`) and the doors pass it here. Only
// the words change; the keys, kinds, limits and option values are the same
// in every language, and answers are matched by key, never by label, so a
// stored request replays whatever language it was asked in.
//
// MESITA-5956: what is stored is English, whatever the owner's language:
// the labels, Yes/No and the sales range Mesita staff read in Admin. The
// door checks a request against the English list and names the owner's
// language only for the refusal; the owner reads the questions in their
// language from business-payments-get, and the pre-fill matches by key.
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

/** The languages the list reads in (MESITA-5955), the console's own. */
export const QUESTIONNAIRE_LANGUAGES = ["en", "es-MX", "pt-BR"] as const;
export type QuestionnaireLanguage = (typeof QUESTIONNAIRE_LANGUAGES)[number];

/** The body's `lang`, read: one of the three, else English (an older console
 *  sends none). "es" and "pt" read as their one catalog. */
export function questionnaireLanguage(raw: unknown): QuestionnaireLanguage {
  if (typeof raw !== "string") return "en";
  const tag = raw.trim().toLowerCase();
  if (tag === "es" || tag.startsWith("es-")) return "es-MX";
  if (tag === "pt" || tag.startsWith("pt-")) return "pt-BR";
  return "en";
}

/** The words of the list and of its refusals, per language. RFC and CFDI are
 *  the names of Mexico's tax id and invoice, the same in every language. */
type Copy = {
  labels: Record<
    | "legal_name" | "tax_id" | "years_operating" | "locations" | "monthly_sales"
    | "average_bill" | "issues_invoices" | "signer" | "contact_phone" | "use_of_line",
    string
  >;
  averageBillHint: string;
  under: (money: string) => string;
  over: (money: string) => string;
  between: (from: string, to: string) => string;
  yes: string;
  no: string;
  answer: (label: string) => string;
  mustBeText: (label: string) => string;
  tooLong: (label: string, max: number) => string;
  oneLine: (label: string) => string;
  wholeNumber: (label: string) => string;
  outOfRange: (label: string, min: number, max: number) => string;
  yesOrNo: (label: string) => string;
  pickOne: (label: string) => string;
  noAnswers: string;
  changed: string;
};

const COPY: Record<QuestionnaireLanguage, Copy> = {
  en: {
    labels: {
      legal_name: "Legal name of the business",
      tax_id: "Tax ID (RFC)",
      years_operating: "Years in operation",
      locations: "Number of locations",
      monthly_sales: "Average monthly sales",
      average_bill: "Average bill per table",
      issues_invoices: "Does the business issue invoices (CFDI)?",
      signer: "Name and role of the person signing",
      contact_phone: "Contact phone, preferably WhatsApp",
      use_of_line: "What the credit line will be used for, in one sentence",
    },
    averageBillHint: "In your currency, no cents",
    under: (m) => `Under ${m}`,
    over: (m) => `Over ${m}`,
    between: (a, b) => `${a} to ${b}`,
    yes: "Yes",
    no: "No",
    answer: (l) => `Answer "${l}"`,
    mustBeText: (l) => `"${l}" must be text`,
    tooLong: (l, max) => `"${l}" can have at most ${max} characters`,
    oneLine: (l) => `"${l}" must be one line of text`,
    wholeNumber: (l) => `"${l}" must be a whole number`,
    outOfRange: (l, min, max) => `"${l}" must be between ${min} and ${max}`,
    yesOrNo: (l) => `"${l}" must be yes or no`,
    pickOne: (l) => `Pick one option for "${l}"`,
    noAnswers: "Answer the questions to send the request. Reload the page if you see none",
    changed: "The questions changed. Reload the page and answer again",
  },
  "es-MX": {
    labels: {
      legal_name: "Razón social del negocio",
      tax_id: "RFC",
      years_operating: "Años en operación",
      locations: "Número de sucursales",
      monthly_sales: "Ventas mensuales promedio",
      average_bill: "Cuenta promedio por mesa",
      issues_invoices: "¿El negocio emite facturas (CFDI)?",
      signer: "Nombre y cargo de quien firma",
      contact_phone: "Teléfono de contacto, de preferencia WhatsApp",
      use_of_line: "Para qué se usará la línea de crédito, en una frase",
    },
    averageBillHint: "En tu moneda, sin centavos",
    under: (m) => `Menos de ${m}`,
    over: (m) => `Más de ${m}`,
    between: (a, b) => `De ${a} a ${b}`,
    yes: "Sí",
    no: "No",
    answer: (l) => `Responde "${l}"`,
    mustBeText: (l) => `"${l}" debe ser texto`,
    tooLong: (l, max) => `"${l}" puede tener como máximo ${max} caracteres`,
    oneLine: (l) => `"${l}" debe ser una sola línea de texto`,
    wholeNumber: (l) => `"${l}" debe ser un número entero`,
    outOfRange: (l, min, max) => `"${l}" debe estar entre ${min} y ${max}`,
    yesOrNo: (l) => `"${l}" debe ser sí o no`,
    pickOne: (l) => `Elige una opción para "${l}"`,
    noAnswers: "Responde las preguntas para enviar la solicitud. Recarga la página si no ves ninguna",
    changed: "Las preguntas cambiaron. Recarga la página y responde de nuevo",
  },
  "pt-BR": {
    labels: {
      legal_name: "Razão social da empresa",
      tax_id: "RFC",
      years_operating: "Anos de operação",
      locations: "Número de unidades",
      monthly_sales: "Vendas mensais médias",
      average_bill: "Conta média por mesa",
      issues_invoices: "A empresa emite notas fiscais (CFDI)?",
      signer: "Nome e cargo de quem assina",
      contact_phone: "Telefone de contato, de preferência WhatsApp",
      use_of_line: "Para que a linha de crédito será usada, em uma frase",
    },
    averageBillHint: "Na sua moeda, sem centavos",
    under: (m) => `Menos de ${m}`,
    over: (m) => `Mais de ${m}`,
    between: (a, b) => `De ${a} a ${b}`,
    yes: "Sim",
    no: "Não",
    answer: (l) => `Responda "${l}"`,
    mustBeText: (l) => `"${l}" deve ser texto`,
    tooLong: (l, max) => `"${l}" pode ter no máximo ${max} caracteres`,
    oneLine: (l) => `"${l}" deve ser uma única linha de texto`,
    wholeNumber: (l) => `"${l}" deve ser um número inteiro`,
    outOfRange: (l, min, max) => `"${l}" deve estar entre ${min} e ${max}`,
    yesOrNo: (l) => `"${l}" deve ser sim ou não`,
    pickOne: (l) => `Escolha uma opção para "${l}"`,
    noAnswers: "Responda às perguntas para enviar o pedido. Recarregue a página se não vir nenhuma",
    changed: "As perguntas mudaram. Recarregue a página e responda de novo",
  },
};

/** The list as one place reads it, in `lang` (English unless named).
 *  `money` writes a whole amount in the place's currency ("MX$100,000",
 *  "US$100,000"); credit-lines-catalog.ts' creditQuestions passes the one money
 *  format for a currency code. */
export function creditQuestionnaire(
  money: (wholeUnits: number) => string,
  lang: QuestionnaireLanguage = "en",
): readonly Question[] {
  const c = COPY[lang];
  const range = (r: (typeof SALES_RANGES)[number]): string => {
    if (r.from === null) return c.under(money(r.to ?? 0));
    if (r.to === null) return c.over(money(r.from));
    return c.between(money(r.from), money(r.to));
  };
  const l = c.labels;
  return [
    { key: "legal_name", label: l.legal_name, kind: "text", max: 200 },
    { key: "tax_id", label: l.tax_id, kind: "text", max: 20 },
    { key: "years_operating", label: l.years_operating, kind: "integer", min: 0, max: 200 },
    { key: "locations", label: l.locations, kind: "integer", min: 1, max: 10_000 },
    {
      key: "monthly_sales",
      label: l.monthly_sales,
      kind: "choice",
      options: SALES_RANGES.map((r) => ({ value: r.value, label: range(r) })),
    },
    {
      key: "average_bill",
      label: l.average_bill,
      kind: "integer",
      min: 1,
      max: 10_000_000,
      hint: c.averageBillHint,
    },
    { key: "issues_invoices", label: l.issues_invoices, kind: "boolean" },
    { key: "signer", label: l.signer, kind: "text", max: 120 },
    { key: "contact_phone", label: l.contact_phone, kind: "text", max: 30 },
    { key: "use_of_line", label: l.use_of_line, kind: "text", max: 300 },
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

type QuestionnaireReason =
  | "not_an_object"
  | "unknown_question"
  | "missing"
  | "wrong_type"
  | "empty"
  | "too_long"
  | "out_of_range"
  | "not_an_option";

type QuestionnaireError = {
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

/** A question's label in `c`'s language, by key (MESITA-5956); the label as
 *  asked for a key the copy does not name (a test's own list). */
const labelIn = (q: Question, c: Copy): string =>
  Object.hasOwn(c.labels, q.key) ? c.labels[q.key as keyof Copy["labels"]] : q.label;

/** One answer checked against `q`. What is stored reads as `q` reads, with
 *  Yes/No in English; a refusal names the question in `c`'s language. */
function checkOne(q: Question, raw: unknown, c: Copy = COPY.en): StoredAnswer | QuestionnaireError {
  const stored = (value: AnswerValue, display: string): StoredAnswer => ({ key: q.key, label: q.label, value, display });
  const label = c === COPY.en ? q.label : labelIn(q, c);
  if (raw === undefined || raw === null) return refuse(q.key, "missing", c.answer(label));
  if (q.kind === "text") {
    if (typeof raw !== "string") return refuse(q.key, "wrong_type", c.mustBeText(label));
    const text = raw.trim();
    if (!text) return refuse(q.key, "empty", c.answer(label));
    // Counted in characters, as the dialog's input counts them. A character
    // is at most two UTF-16 units, so a text over twice the limit is refused
    // on its length alone, without being expanded (MESITA-5651).
    if (text.length > q.max * 2 || [...text].length > q.max) return refuse(q.key, "too_long", c.tooLong(label, q.max));
    if (CONTROL.test(text)) return refuse(q.key, "wrong_type", c.oneLine(label));
    return stored(text, text);
  }
  if (q.kind === "integer") {
    if (typeof raw !== "number" || !Number.isInteger(raw)) return refuse(q.key, "wrong_type", c.wholeNumber(label));
    if (raw < q.min || raw > q.max) return refuse(q.key, "out_of_range", c.outOfRange(label, q.min, q.max));
    return stored(raw, String(raw));
  }
  if (q.kind === "boolean") {
    if (typeof raw !== "boolean") return refuse(q.key, "wrong_type", c.yesOrNo(label));
    return stored(raw, raw ? COPY.en.yes : COPY.en.no);
  }
  if (typeof raw !== "string") return refuse(q.key, "wrong_type", c.pickOne(label));
  const option = q.options.find((o) => o.value === raw);
  if (!option) return refuse(q.key, "not_an_option", c.pickOne(label));
  return stored(option.value, option.label);
}

/** The answers a new request carries, checked against the list: an object
 *  with one answer per question and nothing else. A request with none is
 *  refused (MESITA-5651). The first problem, in the list's order, is the one
 *  answered (unknown keys first). Refusals read in `lang` (MESITA-5955).
 *  MESITA-5956: pass the English list (creditQuestions(currency)): the
 *  answers are stored with its words, which Mesita staff read; only the
 *  refusal, which the owner reads, names the question in `lang`. */
export function checkQuestionnaire(
  raw: unknown,
  questions: readonly Question[] = CREDIT_QUESTIONNAIRE,
  lang: QuestionnaireLanguage = "en",
): { ok: true; questionnaire: StoredQuestionnaire } | QuestionnaireError {
  const c = COPY[lang];
  if (raw === undefined || raw === null) {
    return refuse(null, "missing", c.noAnswers);
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    // A wrong body, never what an owner typed: English for whoever reads the code.
    return refuse(null, "not_an_object", "questionnaire must be an object of answers by question key");
  }
  const answers = raw as Record<string, unknown>;
  const known = new Set(questions.map((q) => q.key));
  const unknown = Object.keys(answers).find((k) => !known.has(k));
  if (unknown !== undefined) {
    return refuse(unknown.slice(0, 60), "unknown_question", c.changed);
  }
  const questionnaire: StoredQuestionnaire = [];
  for (const q of questions) {
    const one = checkOne(q, Object.hasOwn(answers, q.key) ? answers[q.key] : undefined, c);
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
