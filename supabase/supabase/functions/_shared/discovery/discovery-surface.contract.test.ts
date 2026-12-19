import { assertEquals } from "jsr:@std/assert@1";

// MESITA-7432: the admin's table has the feeds the Edge Functions rank.
import * as serverFeeds from "./discovery-feeds.ts";
import * as adminFeeds from "../../../../../apps/web-admin/src/app/(app)/filters-config/discovery-feeds.ts";

Deno.test("admin Feeds rows are the feeds the Edge Functions rank (MESITA-7432)", () => {
  assertEquals(adminFeeds.FEED_KEYS, serverFeeds.FEED_KEYS);
  assertEquals(adminFeeds.FEEDS, serverFeeds.FEEDS);
});
