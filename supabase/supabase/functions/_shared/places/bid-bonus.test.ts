// MESITA-7659: the Bid Bonus button's percent fails closed. A card never
// offers a bid while bids are off, and never prints a guessed bonus.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { bidPctFromBps, bidTopPct } from "./bid-bonus.ts";
import { listRowBid } from "../business/payments-list-row.ts";

function world(flag: boolean, config: { data: { start_bps: unknown } | null; error: { message: string } | null }) {
  const from = (table: string) => {
    const result = table === "app_config" ? { data: { feature_flags: { bids: flag } }, error: null } : config;
    const q = { select: () => q, eq: () => q, limit: () => q, maybeSingle: () => Promise.resolve(result), single: () => Promise.resolve(result) };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

Deno.test("bidTopPct: the stored start bonus with bids on; null with the flag off, a failed read or no row", async () => {
  assertEquals(await bidTopPct(world(true, { data: { start_bps: 5000 }, error: null })), 50);
  assertEquals(await bidTopPct(world(false, { data: { start_bps: 5000 }, error: null })), null);
  assertEquals(await bidTopPct(world(true, { data: null, error: { message: "boom" } })), null);
  assertEquals(await bidTopPct(world(true, { data: null, error: null })), null);
});

Deno.test("bidPctFromBps: whole percent, never zero or a non-number", () => {
  assertEquals(bidPctFromBps(4250), 43);
  assertEquals(bidPctFromBps(0), null);
  assertEquals(bidPctFromBps("5000"), null);
});

Deno.test("listRowBid: only a place that takes bids, and only with a bonus read", () => {
  assertEquals(listRowBid(true, 50), { bid_pct: 50 });
  assertEquals(listRowBid(false, 50), {});
  assertEquals(listRowBid(true, null), {});
});
