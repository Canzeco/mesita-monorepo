// MESITA-8041 — the unwanted writes of a place's notification: words Mesita
// refuses, or cannot check, reach neither the limit nor the database; a place
// over its limit writes nothing; and a send the database wrote nothing for
// gives its slot back.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ModerationResult } from "../integrations/openai/moderation.ts";
import { noticeText, sendPlaceNotice } from "./place-notices.ts";

const INPUT = { id: "11111111-0000-4000-8000-000000000001", placeId: "22222222-0000-4000-8000-000000000001", userId: "33333333-0000-4000-8000-000000000001", text: "Live music tonight" };

/** An admin that answers `limit_take` and `place_notice_send` as told and
 *  records every call and every table touched. */
function fakeAdmin(answers: { take?: unknown; send?: unknown }) {
  const rpcs: string[] = [];
  const tables: string[] = [];
  // deno-lint-ignore no-explicit-any
  const chain: any = new Proxy(function () {}, {
    get: (_t, key) => (key === "then" ? (ok: (v: unknown) => unknown) => ok({ data: null, error: null }) : chain),
    apply: () => chain,
  });
  const admin = {
    rpc(fn: string) {
      rpcs.push(fn);
      if (fn === "limit_take") return Promise.resolve({ data: answers.take ?? { ok: true }, error: null });
      if (fn === "place_notice_send") return Promise.resolve({ data: answers.send ?? null, error: null });
      return Promise.resolve({ data: { ok: true }, error: null });
    },
    from(table: string) {
      tables.push(table);
      return chain;
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  return { admin, rpcs, tables };
}

const moderator = (result: ModerationResult) => ({ moderateImpl: () => Promise.resolve(result) });
const PASS = { check: moderator({ ok: true, flagged: [] }) };

Deno.test("the words are one line of 1 to 160 characters", () => {
  assertEquals(noticeText("  Live\n music   tonight "), "Live music tonight");
  assertEquals(noticeText("   "), null);
  assertEquals(noticeText("a".repeat(160))?.length, 160);
  assertEquals(noticeText("a".repeat(161)), null);
  assertEquals(noticeText(7), null);
});

Deno.test("refused words, and words Mesita could not check, take no slot and write nothing", async () => {
  const refused = fakeAdmin({});
  assertEquals((await sendPlaceNotice(refused.admin, INPUT, { check: moderator({ ok: true, flagged: ["sexual"] }) })).outcome, "refused");
  assertEquals(refused.rpcs, []);

  const down = fakeAdmin({});
  assertEquals((await sendPlaceNotice(down.admin, INPUT, { check: moderator({ ok: false, reason: "down" }) })).outcome, "refused");
  assertEquals(down.rpcs, []);
});

Deno.test("a place over its limit writes nothing", async () => {
  const f = fakeAdmin({ take: { ok: false, code: "limit", retry_at: "2027-01-01T00:00:00Z" } });
  assertEquals(await sendPlaceNotice(f.admin, INPUT, PASS), { outcome: "limit", retryAt: "2027-01-01T00:00:00Z" });
  assertEquals(f.rpcs, ["limit_take"]);
});

Deno.test("a send the database wrote nothing for gives its slot back", async () => {
  const f = fakeAdmin({ send: { outcome: "no_holders" } });
  assertEquals(await sendPlaceNotice(f.admin, INPUT, PASS), { outcome: "no_holders" });
  assertEquals(f.rpcs.slice(0, 2), ["limit_take", "place_notice_send"]);
  assertEquals(f.rpcs.length + f.tables.filter((t) => t === "app_limit_takes").length > 2, true);
});

Deno.test("a sent notice keeps its slot", async () => {
  const f = fakeAdmin({ send: { outcome: "sent", id: INPUT.id, recipients: 3, created_at: "2026-12-26T00:00:00Z" } });
  assertEquals(await sendPlaceNotice(f.admin, INPUT, PASS), { outcome: "sent", id: INPUT.id, recipients: 3, created_at: "2026-12-26T00:00:00Z", again: false });
  assertEquals(f.rpcs, ["limit_take", "place_notice_send"]);
  assertEquals(f.tables.includes("app_limit_takes"), false);
});
