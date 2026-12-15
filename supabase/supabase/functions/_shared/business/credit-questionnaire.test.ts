// MESITA-5598: the credit request questionnaire's one check. What a request
// stores is what the owner signed with it, so a wrong answer must be refused
// before the row is written, with the question it is about.
// MESITA-5651: no answers is refused, a replay is compared with the stored
// answers and not with today's list, and the sales ranges name the currency.

import { assertEquals } from "jsr:@std/assert@1";
import {
  checkQuestionnaire,
  CREDIT_QUESTIONNAIRE,
  prefillAnswers,
  type Question,
  QUESTIONNAIRE_LANGUAGES,
  questionnaireLanguage,
  sameAnswers,
  storedQuestionnaire,
} from "./credit-questionnaire.ts";
import { creditQuestions } from "./credit-lines-catalog.ts";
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
  // MESITA-5651: a request with no answers at all.
  assertEquals(reason(null), "missing:null");
  assertEquals(reason(undefined), "missing:null");
  // A key the object only inherits is not an answer.
  assertEquals(reason(Object.create(ANSWERS)), "missing:legal_name");
});

Deno.test("questionnaire: an answer far over the limit is refused on its length, without expanding it", () => {
  const one: Question[] = [{ key: "tax_id", label: "Tax ID (RFC)", kind: "text", max: 20 }];
  // Counting characters walks the string. For the length of this test that
  // walk throws, so a refusal proves the long answer was never expanded.
  const walk = String.prototype[Symbol.iterator];
  let walked = 0;
  String.prototype[Symbol.iterator] = function (this: string) {
    walked++;
    throw new Error("an over-long answer was expanded");
  };
  try {
    assertEquals(reason({ tax_id: "x".repeat(41) }, one), "too_long:tax_id", "one over twice the limit");
    assertEquals(reason({ tax_id: "x".repeat(2_000_000) }, one), "too_long:tax_id");
    assertEquals(walked, 0);
  } finally {
    String.prototype[Symbol.iterator] = walk;
  }
  // Up to twice the limit the characters are counted: 40 units, 20 characters.
  assertEquals(reason({ tax_id: "𝒳".repeat(20) }, one), "ok");
  assertEquals(reason({ tax_id: "x".repeat(40) }, one), "too_long:tax_id");
});

Deno.test("questionnaire: the sales ranges read in the place's currency, US$ for a USD place and MX$ for an MXN place", () => {
  const ranges = (currency: string) => {
    const q = creditQuestions(currency).find((x) => x.key === "monthly_sales");
    return q?.kind === "choice" ? q.options : [];
  };
  assertEquals(ranges("USD"), [
    { value: "under_100k", label: "Under US$100,000" },
    { value: "100k_500k", label: "US$100,000 to US$500,000" },
    { value: "500k_1m", label: "US$500,000 to US$1,000,000" },
    { value: "1m_5m", label: "US$1,000,000 to US$5,000,000" },
    { value: "over_5m", label: "Over US$5,000,000" },
  ]);
  assertEquals(ranges("MXN").map((o) => o.label), [
    "Under MX$100,000", "MX$100,000 to MX$500,000", "MX$500,000 to MX$1,000,000", "MX$1,000,000 to MX$5,000,000", "Over MX$5,000,000",
  ]);
  assertEquals(ranges("mxn"), ranges("MXN"));
  assertEquals(ranges("EUR")[0].label, "Under €100,000");
  // The module's own default list is the MXN one, in the one money format.
  assertEquals(creditQuestions("MXN"), CREDIT_QUESTIONNAIRE);
  // Only the labels differ: the values a request stores are the same everywhere.
  assertEquals(ranges("USD").map((o) => o.value), ranges("MXN").map((o) => o.value));
  const usd = checkQuestionnaire(ANSWERS, creditQuestions("USD"));
  assertEquals(usd.ok && usd.questionnaire[4].display, "US$500,000 to US$1,000,000");
});

Deno.test("questionnaire: the answers as sent are the stored ones or not, whatever today's list asks", () => {
  const a = checkQuestionnaire(ANSWERS);
  if (!a.ok) throw new Error("fixture must be valid");
  const stored = storedQuestionnaire(JSON.parse(JSON.stringify(a.questionnaire)));
  assertEquals(sameAnswers(stored, ANSWERS), true);
  assertEquals(sameAnswers(stored, { ...ANSWERS, signer: "  Ana Pérez, owner " }), true, "text is compared trimmed, as it was stored");
  assertEquals(sameAnswers(stored, { ...ANSWERS, locations: 4 }), false);
  assertEquals(sameAnswers(stored, { ...ANSWERS, locations: "3" }), false, "a number is not its text");
  const { signer: _signer, ...fewer } = ANSWERS;
  assertEquals(sameAnswers(stored, fewer), false);
  assertEquals(sameAnswers(stored, { ...ANSWERS, extra: 1 }), false);
  assertEquals(sameAnswers(stored, Object.create(ANSWERS)), false, "inherited keys are not answers");
  assertEquals(sameAnswers(stored, null), false);
  assertEquals(sameAnswers(stored, [ANSWERS]), false);
  assertEquals(sameAnswers(stored, "answers"), false);
  assertEquals(sameAnswers(null, ANSWERS), false);
  assertEquals(sameAnswers(null, null), true);
  assertEquals(sameAnswers(null, undefined), true);
  // A relabelled question is still the same answer, and so is one today's
  // list no longer asks.
  assertEquals(sameAnswers(stored!.map((x) => ({ ...x, label: "Renamed" })), ANSWERS), true);
  assertEquals(sameAnswers([{ key: "retired", label: "Retired", value: "x", display: "x" }], { retired: "x" }), true);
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
  const owner = creditQuestionnaireView(rows, true, "MXN");
  assertEquals(owner.questions, CREDIT_QUESTIONNAIRE);
  assertEquals(owner.last_answers, { ...ANSWERS, locations: 4 }, "the newest request that carried answers");
  assertEquals(creditQuestionnaireView(rows, false, "MXN"), { questions: CREDIT_QUESTIONNAIRE, last_answers: null });
  assertEquals(creditQuestionnaireView([line("2026-12-04T00:00:00Z", null)], true, "MXN").last_answers, null);
  assertEquals(creditQuestionnaireView(null, true, "MXN").last_answers, null, "a failed read of the lines");
  // MESITA-5651: the list the page answers is the place's own, and the last
  // answers pre-fill it whatever currency the ranges read in.
  const usd = creditQuestionnaireView(rows, true, "USD");
  assertEquals(usd.questions, creditQuestions("USD"));
  assertEquals(usd.last_answers, { ...ANSWERS, locations: 4 });
});

// ── MESITA-5955: the list and its refusals read in the owner's language ──

/** What a question is, apart from its words: the same in every language. */
const shape = (q: Question) => {
  const { label: _label, hint: _hint, ...rest } = q as Question & { hint?: string };
  return "options" in rest ? { ...rest, options: rest.options.map((o) => o.value) } : rest;
};

Deno.test("questionnaire language: es-MX and pt-BR ask the same questions with the same keys, kinds, limits and options, only in other words", () => {
  const en = creditQuestions("MXN", "en");
  assertEquals(en, creditQuestions("MXN"), "English unless named");
  for (const lang of QUESTIONNAIRE_LANGUAGES) {
    const list = creditQuestions("MXN", lang);
    assertEquals(list.map(shape), en.map(shape), lang);
    assertEquals(list.every((q) => q.label.length > 0), true, lang);
    if (lang !== "en") assertEquals(list.filter((q, i) => q.label === en[i].label).map((q) => q.key), [], `${lang}: every label is translated`);
  }
  const es = creditQuestions("MXN", "es-MX");
  assertEquals(es.find((q) => q.key === "average_bill")?.hint, "En tu moneda, sin centavos");
  const sales = es.find((q) => q.key === "monthly_sales");
  assertEquals(sales?.kind === "choice" ? sales.options.map((o) => o.label) : null, [
    "Menos de MX$100,000", "De MX$100,000 a MX$500,000", "De MX$500,000 a MX$1,000,000", "De MX$1,000,000 a MX$5,000,000", "Más de MX$5,000,000",
  ]);
});

Deno.test("questionnaire language: refusals read in the owner's language; what is stored is English for staff (MESITA-5956)", () => {
  const list = creditQuestions("MXN");
  const refusal = (answers: unknown, lang: "es-MX" | "pt-BR") => {
    const r = checkQuestionnaire(answers, list, lang);
    return r.ok ? null : r.error;
  };
  assertEquals(refusal({ ...ANSWERS, locations: 0 }, "es-MX"), `"Número de sucursales" debe estar entre 1 y 10000`);
  assertEquals(refusal({ ...ANSWERS, tax_id: " " }, "pt-BR"), `Responda "RFC"`);
  assertEquals(refusal({ ...ANSWERS, issues_invoices: "sí" }, "es-MX"), `"¿El negocio emite facturas (CFDI)?" debe ser sí o no`);
  assertEquals(refusal(null, "es-MX"), "Responde las preguntas para enviar la solicitud. Recarga la página si no ves ninguna");
  assertEquals(refusal({ ...ANSWERS, seats: 3 }, "pt-BR"), "As perguntas mudaram. Recarregue a página e responda de novo");
  const en = checkQuestionnaire(ANSWERS, list);
  if (!en.ok) throw new Error("fixture");
  for (const lang of QUESTIONNAIRE_LANGUAGES) {
    const asked = checkQuestionnaire(ANSWERS, list, lang);
    // Labels, Yes/No and the sales range: the English row, whatever the owner reads.
    assertEquals(asked, en, lang);
  }
  assertEquals(en.questionnaire.find((a) => a.key === "issues_invoices")?.display, "Yes");
  assertEquals(en.questionnaire.find((a) => a.key === "tax_id")?.label, "Tax ID (RFC)");
  assertEquals(en.questionnaire.find((a) => a.key === "monthly_sales")?.display, "MX$500,000 to MX$1,000,000");
  // A request asked in one language replays sent from another: answers by key.
  assertEquals(sameAnswers(en.questionnaire, ANSWERS), true);
});

Deno.test("questionnaire language: the body's lang reads as one of the three, else English", () => {
  assertEquals(
    ["es-MX", "es", "es-AR", "pt-BR", "pt", "PT-pt", "en", "fr", undefined, 7, ""].map(questionnaireLanguage),
    ["es-MX", "es-MX", "es-MX", "pt-BR", "pt-BR", "pt-BR", "en", "en", "en", "en", "en"],
  );
});
