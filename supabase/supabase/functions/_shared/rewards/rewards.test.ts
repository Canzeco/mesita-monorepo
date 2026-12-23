import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { memberName, poweredBy, profileMissing, readRewardPlace, readSettingsInput, settingsFrom, statsFrom } from "./rewards.ts";

Deno.test("settings: a place that never saved reads as off, 5 visits, no line, notice on", () => {
  assertEquals(settingsFrom(null), { saved: false, enabled: false, visits_to_fill: 5, reward_line: null, nearby_notice: true, updated_at: null });
});

// Through the real place reader, which refuses a column name it does not know:
// a scan reads the place after it has counted, so a bad name here would answer
// an error for a visit that was written.
Deno.test("place: the reader knows every column asked for, and closed or archived is not open", async () => {
  const read = (row: Record<string, unknown> | null) => {
    const b: Record<string, unknown> = { then: (done: (v: unknown) => void) => done({ data: row, error: null }) };
    for (const m of ["eq", "maybeSingle"]) b[m] = () => b;
    return readRewardPlace({ from: () => ({ select: () => b }) } as unknown as SupabaseClient, "p");
  };
  const row = { id: "p", name: "Casa", slug: "casa", profile_photo: null, photos: ["a.jpg"], boost_tier: 1, premier_tier: 1, state: "active", closed_at: null };
  assertEquals(await read(row), { id: "p", name: "Casa", slug: "casa", photo: "a.jpg", premier: true, open: true });
  assertEquals((await read({ ...row, state: "hidden" }))?.open, true);
  assertEquals((await read({ ...row, state: "archived" }))?.open, false);
  assertEquals((await read({ ...row, closed_at: "t" }))?.open, false);
  assertEquals(await read(null), null);
});

Deno.test("save: only 5, 8 or 10, a real switch, and a line of 60 at most", () => {
  const ok = (b: Record<string, unknown>) => readSettingsInput({ visits_to_fill: 8, enabled: true, ...b });
  assertEquals(ok({}), { ok: true, input: { visits_to_fill: 8, enabled: true, reward_line: null, nearby_notice: true, expect_updated_at: null } });
  assertEquals(ok({ reward_line: "  A free   coffee ", nearby_notice: false }), {
    ok: true,
    input: { visits_to_fill: 8, enabled: true, reward_line: "A free coffee", nearby_notice: false, expect_updated_at: null },
  });
  assertEquals(ok({ reward_line: "   " }).ok && (ok({ reward_line: "   " }) as { input: { reward_line: unknown } }).input.reward_line, null);
  for (const n of [0, 6, 7, 11, "8", null, 8.5]) assertEquals(readSettingsInput({ visits_to_fill: n, enabled: true }).ok, false);
  assertEquals(readSettingsInput({ visits_to_fill: 5, enabled: "yes" }).ok, false);
  assertEquals(readSettingsInput({ visits_to_fill: 5 }).ok, false);
  assertEquals(ok({ nearby_notice: 1 }).ok, false);
  assertEquals(ok({ reward_line: 4 }).ok, false);
  assertEquals(ok({ reward_line: "x".repeat(60) }).ok, true);
  assertEquals(ok({ reward_line: "x".repeat(61) }), { ok: false, code: "line_too_long", error: "Keep the reward under 60 characters" });
  // The stamp goes to the database as the text it was: a date would drop its microseconds.
  const stamp = "2026-12-22T10:00:00.123456+00:00";
  assertEquals((ok({ updated_at: stamp }) as { input: { expect_updated_at: unknown } }).input.expect_updated_at, stamp);
  for (const bad of ["yesterday", 5, true]) assertEquals((ok({ updated_at: bad }) as { code?: string }).code, "bad_stamp");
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
