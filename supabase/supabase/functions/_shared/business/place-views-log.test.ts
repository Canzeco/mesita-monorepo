import { assertEquals } from "jsr:@std/assert@1";
import { decodeCursor, encodeCursor } from "./place-views-log.ts";

Deno.test("the page cursor round-trips the last row's timestamp, kind and id", () => {
  const next = encodeCursor({ created_at: "2026-12-01T10:00:00.123456+00:00", kind: "viewed", event_id: 42 });
  assertEquals(decodeCursor(next), { at: "2026-12-01T10:00:00.123456+00:00", kind: "viewed", id: 42 });
});

Deno.test("a bare timestamp still pages by time; anything else is refused", () => {
  assertEquals(decodeCursor("2026-12-01T10:00:00Z"), { at: "2026-12-01T10:00:00Z", kind: null, id: null });
  assertEquals(decodeCursor("not a date"), null);
  assertEquals(decodeCursor("2026-12-01T10:00:00Z|bogus|1"), null);
  assertEquals(decodeCursor("2026-12-01T10:00:00Z|viewed|x"), null);
  assertEquals(decodeCursor(7), null);
});
