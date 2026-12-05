// The credit request questionnaire as Business reads it (MESITA-5646): the
// twin of supabase/functions/_shared/business/credit-questionnaire.ts. The
// question list is the server's (`business-payments-get` answers
// `credit_questionnaire`); the request dialog draws whatever it holds and
// keeps no list of its own. The server is the one check of the answers
// (`bad_questionnaire`); here the dialog only turns what was typed into the
// values the door reads, and stops a send with a question left blank.

export type Question =
  | { key: string; label: string; kind: "text"; max: number; hint?: string }
  | { key: string; label: string; kind: "integer"; min: number; max: number; hint?: string }
  | { key: string; label: string; kind: "choice"; options: { value: string; label: string }[]; hint?: string }
  | { key: string; label: string; kind: "boolean"; hint?: string };

export type AnswerValue = string | number | boolean;

export type CreditQuestionnaire = {
  questions: Question[];
  /** The place's last answers by question key; null with none, and for a
   *  reader who cannot send a request. */
  last_answers: Record<string, AnswerValue> | null;
};

/** What the dialog holds while the owner types: text, digits and the picked
 *  option as strings, yes/no as a boolean; a key that is absent is blank. */
export type AnswerDraft = Record<string, string | boolean>;

/** The questions answered in the place's money: a bare whole number on the
 *  server, shown and typed with the currency in front. The question shape
 *  carries no unit, so the key names it. */
const MONEY_KEYS: ReadonlySet<string> = new Set(["average_bill"]);
export const isMoneyQuestion = (q: Question): boolean => q.kind === "integer" && MONEY_KEYS.has(q.key);

function readQuestion(v: unknown): Question | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.key !== "string" || !o.key || typeof o.label !== "string") return null;
  const base = { key: o.key, label: o.label, ...(typeof o.hint === "string" && o.hint ? { hint: o.hint } : {}) };
  if (o.kind === "text" && typeof o.max === "number") return { ...base, kind: "text", max: o.max };
  if (o.kind === "integer" && typeof o.min === "number" && typeof o.max === "number") return { ...base, kind: "integer", min: o.min, max: o.max };
  if (o.kind === "boolean") return { ...base, kind: "boolean" };
  if (o.kind === "choice" && Array.isArray(o.options)) {
    const options = o.options.filter(
      (x): x is { value: string; label: string } =>
        !!x && typeof x === "object" && typeof (x as { value?: unknown }).value === "string" && typeof (x as { label?: unknown }).label === "string",
    );
    return { ...base, kind: "choice", options: options.map((x) => ({ value: x.value, label: x.label })) };
  }
  return null;
}

/** `credit_questionnaire` off the wire; null from an older server. A question
 *  of a kind this build cannot draw is left out: the door then names it as
 *  unanswered instead of the dialog guessing at an input. */
export function readCreditQuestionnaire(v: unknown): CreditQuestionnaire | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { questions?: unknown; last_answers?: unknown };
  if (!Array.isArray(o.questions)) return null;
  const questions = o.questions.map(readQuestion).filter((q): q is Question => q !== null);
  const last: Record<string, AnswerValue> = {};
  if (o.last_answers && typeof o.last_answers === "object" && !Array.isArray(o.last_answers)) {
    for (const [k, a] of Object.entries(o.last_answers as Record<string, unknown>)) {
      if (typeof a === "string" || typeof a === "number" || typeof a === "boolean") last[k] = a;
    }
  }
  return { questions, last_answers: Object.keys(last).length > 0 ? last : null };
}

/** The dialog as it opens: each question pre-filled from the last answers
 *  when the value still fits the question, blank otherwise. */
export function draftFromLast(q: CreditQuestionnaire): AnswerDraft {
  const draft: AnswerDraft = {};
  for (const question of q.questions) {
    const last = q.last_answers?.[question.key];
    if (last === undefined) continue;
    if (question.kind === "boolean") {
      if (typeof last === "boolean") draft[question.key] = last;
    } else if (question.kind === "integer") {
      if (typeof last === "number" && Number.isInteger(last)) draft[question.key] = String(last);
    } else if (question.kind === "choice") {
      if (typeof last === "string" && question.options.some((o) => o.value === last)) draft[question.key] = last;
    } else if (typeof last === "string") {
      draft[question.key] = last;
    }
  }
  return draft;
}

/** What a typed whole number keeps: its digits (and a leading minus only
 *  where the question allows one). "1,250" and "MX$1250" read as 1250. */
export function digitsOnly(text: string, allowNegative = false): string {
  const digits = text.replace(/\D/g, "").slice(0, 15);
  return allowNegative && text.trim().startsWith("-") ? `-${digits}` : digits;
}

export type AnswersResult =
  | { ok: true; answers: Record<string, AnswerValue> }
  /** The first question left blank, in the list's order. */
  | { ok: false; field: string; error: string };

/** The two sentences the dialog says itself, about one question's label:
 *  English here, the console's catalog (credit.answerBlank,
 *  credit.answerWhole) from the dialog (MESITA-5955). */
export type DraftSentences = { blank: (label: string) => string; whole: (label: string) => string };

const ENGLISH_SENTENCES: DraftSentences = {
  blank: (label) => `Answer "${label}"`,
  whole: (label) => `"${label}" must be a whole number`,
};

/** The body's `questionnaire`: one answer per question on screen, as the
 *  door reads it (text trimmed, a whole number as a number). A blank answer
 *  stops here with the door's own sentence; every other rule is the door's. */
export function answersFromDraft(
  questions: readonly Question[],
  draft: AnswerDraft,
  say: DraftSentences = ENGLISH_SENTENCES,
): AnswersResult {
  const answers: Record<string, AnswerValue> = {};
  for (const q of questions) {
    const raw = draft[q.key];
    const blank = { ok: false as const, field: q.key, error: say.blank(q.label) };
    if (q.kind === "boolean") {
      if (typeof raw !== "boolean") return blank;
      answers[q.key] = raw;
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text) return blank;
    if (q.kind === "integer") {
      if (!/^-?\d{1,15}$/.test(text)) return { ok: false, field: q.key, error: say.whole(q.label) };
      answers[q.key] = Number(text);
    } else {
      answers[q.key] = text;
    }
  }
  return { ok: true, answers };
}

/** The question a `bad_questionnaire` refusal points at (its `field`), when
 *  it is one on screen. */
export function refusedField(extra: Record<string, unknown> | null | undefined, questions: readonly Question[]): string | null {
  const field = extra?.field;
  return typeof field === "string" && questions.some((q) => q.key === field) ? field : null;
}
