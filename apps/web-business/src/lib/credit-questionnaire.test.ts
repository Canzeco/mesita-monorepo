// The request dialog's questionnaire (MESITA-5646): what the app sends is what
// the door stores. The server's own list and check are read from their
// source, so an edit of the list that the dialog cannot answer fails here.
import { describe, expect, it } from "vitest";
import {
  checkQuestionnaire,
  CREDIT_QUESTIONNAIRE,
  prefillAnswers,
} from "../../../../supabase/supabase/functions/_shared/business/credit-questionnaire";
import { answersFromDraft, digitsOnly, draftFromLast, isMoneyQuestion, readCreditQuestionnaire, refusedField, type AnswerDraft } from "./credit-questionnaire";

/** The door's answer as it crosses the wire. */
const wire = (lastAnswers: unknown = null) => JSON.parse(JSON.stringify({ questions: CREDIT_QUESTIONNAIRE, last_answers: lastAnswers }));

const TYPED: AnswerDraft = {
  legal_name: "  Tacos El Güero SA de CV ",
  tax_id: "TEG010101AAA",
  years_operating: "12",
  locations: "3",
  monthly_sales: "500k_1m",
  average_bill: "850",
  issues_invoices: false,
  signer: "Ana Ruiz, owner",
  contact_phone: "+52 55 1234 5678",
  use_of_line: "Sell vouchers for the December season",
};

describe("readCreditQuestionnaire", () => {
  it("reads every question the server asks today, in order", () => {
    const q = readCreditQuestionnaire(wire());
    expect(q?.questions.map((x) => x.key)).toEqual(CREDIT_QUESTIONNAIRE.map((x) => x.key));
    expect(q?.last_answers).toBeNull();
  });
  it("draws a question added on the server with no change to the app", () => {
    const q = readCreditQuestionnaire({ questions: [...wire().questions, { key: "seats", label: "Seats", kind: "integer", min: 1, max: 5000 }], last_answers: null });
    expect(q?.questions.at(-1)).toEqual({ key: "seats", label: "Seats", kind: "integer", min: 1, max: 5000 });
  });
  it("is null from a server that sends no questionnaire, and skips what it cannot draw", () => {
    expect(readCreditQuestionnaire(undefined)).toBeNull();
    expect(readCreditQuestionnaire({ questions: "x" })).toBeNull();
    expect(readCreditQuestionnaire({ questions: [{ key: "a", label: "A", kind: "date" }, { key: "b", label: "B", kind: "boolean" }] })?.questions.map((x) => x.key)).toEqual(["b"]);
  });
});

describe("answersFromDraft", () => {
  const questions = readCreditQuestionnaire(wire())!.questions;

  it("what the dialog sends passes the door's check and is stored as typed", () => {
    const built = answersFromDraft(questions, TYPED);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.answers).toMatchObject({ legal_name: "Tacos El Güero SA de CV", years_operating: 12, average_bill: 850, issues_invoices: false });
    const stored = checkQuestionnaire(built.answers);
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    expect(stored.questionnaire.map((a) => a.key)).toEqual(CREDIT_QUESTIONNAIRE.map((x) => x.key));
    expect(stored.questionnaire.find((a) => a.key === "issues_invoices")?.display).toBe("No");
  });
  it("the same draft builds the same answers, so a retry replays the request", () => {
    expect(answersFromDraft(questions, TYPED)).toEqual(answersFromDraft(questions, { ...TYPED }));
  });
  it("a blank answer stops the send and names its question, first in the list's order", () => {
    expect(answersFromDraft(questions, { ...TYPED, tax_id: "   ", signer: "" })).toEqual({ ok: false, field: "tax_id", error: 'Answer "Tax ID (RFC)"' });
    const { issues_invoices: _unanswered, ...rest } = TYPED;
    expect(answersFromDraft(questions, rest)).toMatchObject({ ok: false, field: "issues_invoices" });
    expect(answersFromDraft(questions, {})).toMatchObject({ ok: false, field: "legal_name" });
  });
  it("sends nothing for a key the server no longer asks", () => {
    const built = answersFromDraft(questions, { ...TYPED, retired_question: "x" });
    expect(built.ok && Object.keys(built.answers)).toEqual(CREDIT_QUESTIONNAIRE.map((x) => x.key));
  });
  it("leaves the range to the door, which names the question", () => {
    const built = answersFromDraft(questions, { ...TYPED, locations: "0" });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const refused = checkQuestionnaire(built.answers);
    expect(refused).toMatchObject({ ok: false, code: "bad_questionnaire", field: "locations", reason: "out_of_range" });
    expect(refusedField(refused as unknown as Record<string, unknown>, questions)).toBe("locations");
  });
});

describe("draftFromLast", () => {
  it("a second request opens on the last answers, and sends them back unchanged", () => {
    const first = answersFromDraft(readCreditQuestionnaire(wire())!.questions, TYPED);
    if (!first.ok) throw new Error("first send");
    const stored = checkQuestionnaire(first.answers);
    if (!stored.ok) throw new Error("door");
    const next = readCreditQuestionnaire(wire(prefillAnswers(stored.questionnaire)))!;
    const draft = draftFromLast(next);
    expect(draft).toMatchObject({ legal_name: "Tacos El Güero SA de CV", years_operating: "12", monthly_sales: "500k_1m", issues_invoices: false });
    expect(answersFromDraft(next.questions, draft)).toEqual(first);
  });
  it("opens blank with no last answers, and on an answer that no longer fits its question", () => {
    expect(draftFromLast(readCreditQuestionnaire(wire())!)).toEqual({});
    expect(draftFromLast(readCreditQuestionnaire(wire({ monthly_sales: "retired_range", locations: "three", issues_invoices: "yes", tax_id: "ABC" }))!)).toEqual({ tax_id: "ABC" });
  });
});

describe("the fields", () => {
  it("a whole number keeps only its digits", () => {
    expect(digitsOnly("MX$1,250")).toBe("1250");
    expect(digitsOnly("12.5")).toBe("125");
    expect(digitsOnly("-4")).toBe("4");
    expect(digitsOnly("-4", true)).toBe("-4");
  });
  it("the average bill is the question typed in the place's money", () => {
    const questions = readCreditQuestionnaire(wire())!.questions;
    expect(questions.filter(isMoneyQuestion).map((q) => q.key)).toEqual(["average_bill"]);
  });
  it("a refusal that names no question on screen marks none", () => {
    const questions = readCreditQuestionnaire(wire())!.questions;
    expect(refusedField({ field: "gone", reason: "unknown_question" }, questions)).toBeNull();
    expect(refusedField({ field: null }, questions)).toBeNull();
    expect(refusedField(null, questions)).toBeNull();
  });
});
