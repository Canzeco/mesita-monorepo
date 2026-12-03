import { assertEquals } from "jsr:@std/assert@1";
import { synthesizeGifts } from "./monitor-analytics.ts";

Deno.test("gifts analytics: claimed and waiting sums, distinct people, 30 days", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const a = synthesizeGifts(
    [
      { sender_id: "a", recipient_id: "x", at: "2026-11-30T10:00:00Z", status: "claimed", amount_cents: 10000 },
      { sender_id: "a", recipient_id: "x", at: "2026-10-01T10:00:00Z", status: "claimed", amount_cents: 5000 },
      { sender_id: "b", recipient_id: null, at: "2026-11-29T10:00:00Z", status: "open", amount_cents: 2000 },
      { sender_id: "c", recipient_id: null, at: "2026-11-01T10:00:00Z", status: "taken_back", amount_cents: 700 },
    ],
    now,
  );
  assertEquals(a, {
    gifts: 4,
    claimed: 2,
    waiting: 1,
    taken_back: 1,
    senders: 3,
    friends: 1,
    gifts30d: 2,
    claimed_cents: 15000,
    waiting_cents: 2000,
  });
});
