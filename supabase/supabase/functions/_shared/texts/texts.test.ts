// MESITA-7421: an app never shows a raw slot or a blank, and a save never
// lands over somebody else's or writes a text the apps cannot draw.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type FakeOp, fakeAdmin } from "../testing/fake-admin.ts";
import { listTextsForAdmin, saveTextsForAdmin } from "./admin-texts.ts";
import { CATALOGS } from "./catalogs.ts";
import { textProblem } from "./rules.ts";
import { repoText, resolveTexts, type SavedText, textsAnswer } from "./texts.ts";
import { draftTexts } from "./translate.ts";

const EN = { app: "phone", key: "pay.reconnecting", language: "en" } as const;
const SLOTTED = "pay.dailyLimitToday"; // holds {{time}}
const STAMP = "2026-12-18T10:00:00.123456+00:00";
const saved = (o: Partial<SavedText>): SavedText => ({ ...EN, value: "Back soon", source_text: null, updated_at: STAMP, ...o });

function admin(rows: SavedText[], rpc: unknown = "saved") {
  const calls: Record<string, unknown>[] = [];
  const fake = fakeAdmin({
    table: (_op: FakeOp) => ({ data: rows }),
    rpc: (_name: string, args: Record<string, unknown>) => {
      calls.push(args);
      return { data: rpc };
    },
  });
  return { admin: fake.client, calls };
}

Deno.test("a saved text wins; one whose key or slots the code lost is left out", () => {
  const texts = resolveTexts(["phone"], [
    saved({}),
    saved({ key: "gone.key", value: "x" }),
    saved({ key: SLOTTED, value: "Try at {{hour}}." }),
  ]).phone!;
  assertEquals(texts.en[EN.key], "Back soon");
  assertEquals("gone.key" in texts.en, false);
  assertEquals(texts.en[SLOTTED], CATALOGS.phone.en[SLOTTED]);
});

Deno.test("the current version is answered without its texts, and a failed read is a 500", async () => {
  const first = await (await textsAnswer(admin([]).admin, ["web"], undefined)).json();
  assertEquals(first.texts.web.en, CATALOGS.web.en);
  const again = await (await textsAnswer(admin([]).admin, ["web"], first.version)).json();
  assertEquals(again, { ok: true, version: first.version, unchanged: true });
  const broken = fakeAdmin({ table: () => ({ error: { message: "down" } }), rpc: () => ({}) });
  assertEquals((await textsAnswer(broken.client, ["web"], first.version)).status, 500);
});

Deno.test("a text keeps its slots, its currency and its English words", () => {
  const p = (value: string, base: string, english?: string) => textProblem({ app: "phone", key: "k", value, base, english });
  assertEquals(p("Vuelve a las {{time}}", "Back at {{time}}", "Back at {{time}}"), null);
  assert(p("Vuelve", "Back at {{time}}"));
  assert(p("Vuelve {{hora}}", "Back at {{time}}"));
  assert(p("Hola {{name}}", "Hello"));
  assert(p(" ", "Hello"));
  assert(p("Cuesta $200", "Costs MX$200"));
  assert(p("Pagar cuenta", "Pay Bill", "Pay Bill"));
  assertEquals(p("Abre Pay Bill", "Open Pay Bill", "Open Pay Bill"), null);
});

Deno.test("every text of the repo passes its own rule, so any of them can be edited", () => {
  const bad: string[] = [];
  for (const [app, languages] of Object.entries(CATALOGS)) {
    for (const [key, value] of Object.entries(languages["es-MX"])) {
      const english = languages.en[key] ?? languages.en[key.replace(/_many$/, "_other")];
      const problem = textProblem({ app, key, value, base: value, english });
      if (problem) bad.push(`${app} ${key} ${problem}`);
    }
  }
  assertEquals(bad, []);
});

Deno.test("a save carries the stamp it read, stores no repo text and remembers its English", async () => {
  const { admin: db, calls } = admin([saved({})]);
  const es = { ...EN, language: "es-MX" };
  const res = await saveTextsForAdmin(db, "u1", {
    audience: "consumers",
    changes: [
      { ...EN, value: repoText("phone", "en", EN.key), savedAt: STAMP },
      { ...es, value: "Ya casi…", savedAt: null },
    ],
  });
  assertEquals(res.status, 200);
  assertEquals(calls, [{
    p_by: "u1",
    p_changes: [
      { ...EN, value: null, source_text: null, expected: STAMP },
      { ...es, value: "Ya casi…", source_text: repoText("phone", "en", EN.key), expected: null },
    ],
  }]);
});

Deno.test("an unchanged translation is stored when its English changed, and is then up to date", async () => {
  const same = repoText("phone", "es-MX", EN.key)!;
  const { admin: db, calls } = admin([saved({})]);
  await saveTextsForAdmin(db, "u1", { audience: "consumers", changes: [{ ...EN, language: "es-MX", value: same, savedAt: null }] });
  assertEquals((calls[0].p_changes as { value: string; source_text: string }[])[0].value, same);

  const row = async (rows: SavedText[]) =>
    (await (await listTextsForAdmin(admin(rows).admin, { audience: "consumers" })).json()).rows
      .find((r: { app: string; key: string }) => r.app === "phone" && r.key === EN.key);
  assertEquals((await row([saved({})])).englishChanged, true);
  assertEquals((await row([saved({}), saved({ language: "es-MX", value: same, source_text: "Back soon" })])).englishChanged, false);
});

Deno.test("a bad text, an unknown one or a conflict writes nothing", async () => {
  const save = async (change: Record<string, unknown>, rpc?: unknown) => {
    const { admin: db, calls } = admin([], rpc);
    const res = await saveTextsForAdmin(db, "u1", { audience: "consumers", changes: [{ ...EN, savedAt: null, ...change }] });
    return [res.status, calls.length];
  };
  assertEquals(await save({ value: "" }), [400, 0]);
  assertEquals(await save({ key: "nope", value: "x" }), [400, 0]);
  assertEquals(await save({ app: "business", value: "x" }), [400, 0]);
  assertEquals(await save({ value: "Soon", savedAt: "yesterday" }), [400, 0]);
  assertEquals(await save({ value: "Soon" }, "conflict"), [409, 1]);
});

Deno.test("a draft that breaks a rule is asked for once more, then says what is wrong", async () => {
  const answers = ["Pagar {{amount}}", "Pay Bill {{amount}}"];
  let calls = 0;
  // deno-lint-ignore require-await
  const chat = async () => ({ ok: true as const, status: 200, content: "", parsed: { texts: [{ id: 0, es: answers[Math.min(calls++, 1)] }] } });
  const item = { app: "phone" as const, key: "k", english: "Pay Bill {{amount}}", base: "Pay Bill {{amount}}" };
  assertEquals(await draftTexts(chat, "key", "m", [item]), [{ app: "phone", key: "k", value: answers[1], problem: null }]);
  assertEquals(calls, 2);
  calls = 0;
  answers[1] = "Pagar";
  assert((await draftTexts(chat, "key", "m", [item]))![0].problem);
});
