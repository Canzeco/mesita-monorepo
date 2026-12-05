// MESITA-5598: the credit request questionnaire's one check. What a request
// stores is what the owner signed with it, so a wrong answer must be refused
// before the row is written, with the question it is about.

import { assertEquals } from "jsr:@std/assert@1";
import {
  checkQuestionnaire,
  CREDIT_QUESTIONNAIRE,
  prefillAnswers,
  type Question,
  sameQuestionnaire,
  storedQuestionnaire,
} from "./credit-questionnaire.ts";
import { CREDIT_LINE_ERRORS, parseCreditLineRequest } from "./credit-lines.ts";
import { creditQuestionnaireView } from "./payments-page.ts";

export const ANSWERS = {
  legal_name: "Taquería Orinoco SA de CV",
  tax_id: "TOR150101AB1",
  years_operating: 9,
  locations: 3,
  monthly_sales: "500k_1m",
  average_bill: 450,
  issues_invoices: true,
  signer: "Ana Pérez, owner",
  contact_phone: "+52 81 1234 5678",
  use_of_line: "Sell prepaid credit to regulars before the holidays.",
};

const reason = (answers: unknown, questions?: readonly Question[]) => {
  const r = checkQuestionnaire(answers, questions);
  return r.ok ? "ok" : `${r.reason}:${r.field}`;
};

Deno.test("questionnaire: the list has the spec's ten questions, each key once", () => {
  assertEquals(CREDIT_QUESTIONNAIRE.map((q) => q.key), [
    "legal_name", "tax_id", "years_operating", "locations", "monthly_sales",
    "average_bill", "issues_invoices", "signer", "contact_phone", "use_of_line",
  ]);
  assertEquals(new Set(CREDIT_QUESTIONNAIRE.map((q) => q.key)).size, CREDIT_QUESTIONNAIRE.length);
});

Deno.test("questionnaire: valid answers are stored as asked and answered, in the list's order, text trimmed", () => {
  const r = checkQuestionnaire({ ...ANSWERS, legal_name: "  Taquería Orinoco SA de CV  " });
  assertEquals(r.ok, true);
  if (!r.ok) return;
  assertEquals(r.questionnaire.map((a) => a.key), CREDIT_QUESTIONNAIRE.map((q) => q.key));
  assertEquals(r.questionnaire[0], {
    key: "legal_name", label: "Legal name of the business",
    value: "Taquería Orinoco SA de CV", display: "Taquería Orinoco SA de CV",
  });
  assertEquals(r.questionnaire[4], {
    key: "monthly_sales", label: "Average monthly sales",
    value: "500k_1m", display: "MX$500,000 to MX$1,000,000",
  });
  assertEquals([r.questionnaire[2].value, r.questionnaire[2].display], [9, "9"]);
  assertEquals([r.questionnaire[6].value, r.questionnaire[6].display], [true, "Yes"]);
});

Deno.test("questionnaire: an unknown key, a wrong type, an over-length, empty or missing answer is refused with its question", () => {
  assertEquals(reason({ ...ANSWERS, favourite_colour: "red" }), "unknown_question:favourite_colour");
  assertEquals(reason({ ...ANSWERS, legal_name: 7 }), "wrong_type:legal_name");
  assertEquals(reason({ ...ANSWERS, years_operating: "9" }), "wrong_type:years_operating");
  assertEquals(reason({ ...ANSWERS, years_operating: 2.5 }), "wrong_type:years_operating");
  assertEquals(reason({ ...ANSWERS, issues_invoices: "yes" }), "wrong_type:issues_invoices");
  assertEquals(reason({ ...ANSWERS, monthly_sales: 3 }), "wrong_type:monthly_sales");
  assertEquals(reason({ ...ANSWERS, monthly_sales: "lots" }), "not_an_option:monthly_sales");
  assertEquals(reason({ ...ANSWERS, legal_name: "x".repeat(201) }), "too_long:legal_name");
  assertEquals(reason({ ...ANSWERS, legal_name: "x".repeat(200) }), "ok");
  assertEquals(reason({ ...ANSWERS, use_of_line: "ñ".repeat(300) }), "ok", "length counts characters, not bytes");
  assertEquals(reason({ ...ANSWERS, use_of_line: "one\ntwo" }), "wrong_type:use_of_line");
  assertEquals(reason({ ...ANSWERS, tax_id: "   " }), "empty:tax_id");
  assertEquals(reason({ ...ANSWERS, locations: 0 }), "out_of_range:locations");
  assertEquals(reason({ ...ANSWERS, years_operating: 0 }), "ok", "a place that just opened");
  assertEquals(reason({ ...ANSWERS, average_bill: 10_000_001 }), "out_of_range:average_bill");
  const { contact_phone: _phone, ...partial } = ANSWERS;
  assertEquals(reason(partial), "missing:contact_phone");
  assertEquals(reason({ ...ANSWERS, signer: null }), "missing:signer");
  assertEquals(reason([ANSWERS]), "not_an_object:null");
  assertEquals(reason("answers"), "not_an_object:null");
  // A key the object only inherits is not an answer.
  assertEquals(reason(Object.create(ANSWERS)), "missing:legal_name");
});

Deno.test("questionnaire: the request body carries it; a refusal is bad_questionnaire 400 with field and reason", () => {
  const REQ = "11111111-1111-4111-8111-111111111111";
  const base = { request_id: REQ, usd_cents: 100_000 };
  const none = parseCreditLineRequest(base);
  assertEquals("code" in none ? null : none.questionnaire, null, "no answers yet is allowed");
  assertEquals("code" in parseCreditLineRequest({ ...base, questionnaire: null }), false);
  const good = parseCreditLineRequest({ ...base, questionnaire: ANSWERS });
  assertEquals("code" in good ? null : good.questionnaire?.length, 10);
  const bad = parseCreditLineRequest({ ...base, questionnaire: { ...ANSWERS, tax_id: "x".repeat(21) } });
  assertEquals("code" in bad ? [bad.code, bad.extra] : null, ["bad_questionnaire", { field: "tax_id", reason: "too_long" }]);
  assertEquals(CREDIT_LINE_ERRORS.bad_questionnaire, { status: 400, retryable: false });
  // An empty object is a questionnaire with every answer missing, not "none".
  const empty = parseCreditLineRequest({ ...base, questionnaire: {} });
  assertEquals("code" in empty ? empty.extra : null, { field: "legal_name", reason: "missing" });
});

Deno.test("questionnaire: the same answers are the same request; one changed value, or answers against none, is not", () => {
  const a = checkQuestionnaire(ANSWERS);
  const b = checkQuestionnaire({ ...ANSWERS, locations: 4 });
  if (!a.ok || !b.ok) throw new Error("fixtures must be valid");
  assertEquals(sameQuestionnaire(a.questionnaire, storedQuestionnaire(JSON.parse(JSON.stringify(a.questionnaire)))), true);
  assertEquals(sameQuestionnaire(a.questionnaire, b.questionnaire), false);
  assertEquals(sameQuestionnaire(a.questionnaire, null), false);
  assertEquals(sameQuestionnaire(null, a.questionnaire), false);
  assertEquals(sameQuestionnaire(null, null), true);
  // A relabelled question is still the same answer.
  assertEquals(sameQuestionnaire(a.questionnaire, a.questionnaire.map((x) => ({ ...x, label: "Renamed" }))), true);
});

Deno.test("questionnaire: what the row holds is read back, or null when it is not the stored shape", () => {
  assertEquals(storedQuestionnaire(null), null);
  assertEquals(storedQuestionnaire({ legal_name: "x" }), null);
  assertEquals(storedQuestionnaire([{ key: "legal_name", value: { nested: true } }]), null);
  assertEquals(storedQuestionnaire([{ key: "locations", value: 2 }]), [{ key: "locations", label: "locations", value: 2, display: "2" }]);
});

Deno.test("questionnaire: pre-fill keeps only the questions still asked and the values today's list accepts", () => {
  const a = checkQuestionnaire(ANSWERS);
  if (!a.ok) throw new Error("fixture must be valid");
  assertEquals(prefillAnswers(a.questionnaire), ANSWERS);
  assertEquals(prefillAnswers(null), {});
  const edited: Question[] = [
    { key: "legal_name", label: "Legal name", kind: "text", max: 10 },
    { key: "locations", label: "Locations", kind: "integer", min: 1, max: 100 },
    { key: "monthly_sales", label: "Sales", kind: "choice", options: [{ value: "small", label: "Small" }] },
    { key: "new_question", label: "New", kind: "boolean" },
  ];
  assertEquals(prefillAnswers(a.questionnaire, edited), { locations: 3 });
});

Deno.test("questionnaire: the page sends the questions to every reader and the last answers only to who can send a request", () => {
  const a = checkQuestionnaire(ANSWERS);
  const b = checkQuestionnaire({ ...ANSWERS, locations: 4 });
  if (!a.ok || !b.ok) throw new Error("fixtures must be valid");
  const line = (signed_at: string, questionnaire: unknown) =>
    ({ signed_at, questionnaire }) as unknown as Parameters<typeof creditQuestionnaireView>[0] extends readonly (infer R)[] | null ? R : never;
  const rows = [
    line("2026-12-01T00:00:00Z", a.questionnaire),
    line("2026-12-03T00:00:00Z", b.questionnaire),
    line("2026-12-04T00:00:00Z", null),
  ];
  const owner = creditQuestionnaireView(rows, true);
  assertEquals(owner.questions, CREDIT_QUESTIONNAIRE);
  assertEquals(owner.last_answers, { ...ANSWERS, locations: 4 }, "the newest request that carried answers");
  assertEquals(creditQuestionnaireView(rows, false), { questions: CREDIT_QUESTIONNAIRE, last_answers: null });
  assertEquals(creditQuestionnaireView([line("2026-12-04T00:00:00Z", null)], true).last_answers, null);
  assertEquals(creditQuestionnaireView(null, true).last_answers, null, "a failed read of the lines");
});
