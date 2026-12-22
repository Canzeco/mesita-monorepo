import { assertEquals } from "jsr:@std/assert@1";
import { cardShown, memberName, poweredBy, profileMissing, readSettingsInput, settingsFrom, statsFrom } from "./rewards.ts";

Deno.test("settings: a place that never saved reads as off, 5 visits, no line, notice on", () => {
  assertEquals(settingsFrom(null), { saved: false, enabled: false, visits_to_fill: 5, reward_line: null, nearby_notice: true });
});

Deno.test("save: only 5, 8 or 10, a real switch, and a line of 60 at most", () => {
  const ok = (b: Record<string, unknown>) => readSettingsInput({ visits_to_fill: 8, enabled: true, ...b });
  assertEquals(ok({}), { ok: true, input: { visits_to_fill: 8, enabled: true, reward_line: null, nearby_notice: true } });
  assertEquals(ok({ reward_line: "  A free   coffee ", nearby_notice: false }), {
    ok: true,
    input: { visits_to_fill: 8, enabled: true, reward_line: "A free coffee", nearby_notice: false },
  });
  assertEquals(ok({ reward_line: "   " }).ok && (ok({ reward_line: "   " }) as { input: { reward_line: unknown } }).input.reward_line, null);
  for (const n of [0, 6, 7, 11, "8", null, 8.5]) assertEquals(readSettingsInput({ visits_to_fill: n, enabled: true }).ok, false);
  assertEquals(readSettingsInput({ visits_to_fill: 5, enabled: "yes" }).ok, false);
  assertEquals(readSettingsInput({ visits_to_fill: 5 }).ok, false);
  assertEquals(ok({ nearby_notice: 1 }).ok, false);
  assertEquals(ok({ reward_line: 4 }).ok, false);
  assertEquals(ok({ reward_line: "x".repeat(60) }).ok, true);
  assertEquals(ok({ reward_line: "x".repeat(61) }), { ok: false, code: "line_too_long", error: "Keep the reward under 60 characters" });
});

Deno.test("card: shown while on; off, only to a member whose card is full", () => {
  const m = (full: boolean, left = false) => ({ full_at: full ? "t" : null, left_at: left ? "t" : null });
  assertEquals(cardShown({ enabled: true }, null), true);
  assertEquals(cardShown({ enabled: false }, null), false);
  assertEquals(cardShown({ enabled: false }, m(false)), false);
  assertEquals(cardShown({ enabled: false }, m(true)), true);
  assertEquals(cardShown({ enabled: false }, m(true, true)), false);
});

Deno.test("Powered by Mesita: gone only for a Premier place while Premier is on", () => {
  assertEquals(poweredBy({ premier: false }, true), true);
  assertEquals(poweredBy({ premier: true }, true), false);
  assertEquals(poweredBy({ premier: true }, false), true);
});

Deno.test("join: needs a first name and a year of birth, nothing else", () => {
  assertEquals(profileMissing(null), ["first_name", "birth_year"]);
  assertEquals(profileMissing({ first_name: " ", birth_year: 1990 }), ["first_name"]);
  assertEquals(profileMissing({ first_name: "Ana", birth_year: null }), ["birth_year"]);
  assertEquals(profileMissing({ first_name: "Ana", birth_year: 1990 }), []);
});

Deno.test("members: a first name and one initial; numbers read as numbers", () => {
  assertEquals(memberName("Ana", "garcía"), "Ana G.");
  assertEquals(memberName("Ana", null), "Ana");
  assertEquals(memberName("", "García"), null);
  assertEquals(statsFrom({ members: "3", visits: 9 }), { members: 3, visits: 9, cards_filled: 0, rewards_given: 0 });
});
