// MESITA-6189: Block and Report name the person behind a view from place_events.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { subjectOf } from "./social-subject.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";

function fake(rows: Record<string, { consumer_id: string }[]>, seen: string[]) {
  return {
    from(table: string) {
      seen.push(table);
      const q = {
        select: () => q,
        eq: () => q,
        order: () => q,
        limit: () => Promise.resolve({ data: rows[table] ?? [], error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

Deno.test("a viewed row is read from place_events, a saved row from place_activity", async () => {
  const seen: string[] = [];
  const admin = fake({ place_events: [{ consumer_id: "c1" }], place_activity: [] }, seen);
  assertEquals(await subjectOf(admin, PLACE, "viewed", "2026-12-01T10:00:00Z"), { ok: true, id: "c1" });
  const gone = await subjectOf(admin, PLACE, "saved", "2026-12-01T10:00:00Z");
  assertEquals(gone, { ok: false, status: 404, error: "That person is gone" });
  assertEquals(seen, ["place_events", "place_activity"]);
});
