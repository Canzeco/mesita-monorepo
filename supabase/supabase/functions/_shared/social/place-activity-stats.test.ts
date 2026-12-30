import { assertEquals } from "jsr:@std/assert@1";
import { fetchPlaceProfileStats } from "./place-activity-stats.ts";

// MESITA-8117: views are the card seen on a screen, every source added up;
// opens (`viewed`) are place_view_counts; likes are place_like_counts, Public members only (MESITA-8173).
Deno.test("fetchPlaceProfileStats counts views, opens and likes apart", async () => {
  const admin = {
    rpc(fn: string, args: { p_place_ids?: string[]; p_place_id?: string }) {
      if (fn === "place_impressions_sources") {
        assertEquals(args.p_place_id, "p1");
        return Promise.resolve({ data: [{ source: "home", impressions: "40" }, { source: "search", impressions: 2 }], error: null });
      }
      assertEquals(fn, "place_view_counts");
      assertEquals(args.p_place_ids, ["p1"]);
      return Promise.resolve({ data: [{ place_id: "p1", views: "3" }], error: null });
    },
    from(table: string) {
      assertEquals(table, "place_like_counts");
      return {
        select: () => ({
          eq: (col: string, id: string) => {
            assertEquals([col, id], ["place_id", "p1"]);
            return { maybeSingle: () => Promise.resolve({ data: { likes: 1 }, error: null }) };
          },
        }),
      };
    },
  };
  const stats = await fetchPlaceProfileStats(admin as never, "p1");
  assertEquals(stats, { views: 42, viewed: 3, saved: 1 });
});

Deno.test("fetchPlaceProfileStats: none is 0, a failed views read is null", async () => {
  let failed = false;
  const admin = {
    rpc: (fn: string) =>
      Promise.resolve(
        failed && fn === "place_impressions_sources"
          ? { data: null, error: { message: "down" } }
          : { data: [], error: null },
      ),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }),
  };
  assertEquals(await fetchPlaceProfileStats(admin as never, "p1"), { views: 0, viewed: 0, saved: 0 });
  failed = true;
  assertEquals(await fetchPlaceProfileStats(admin as never, "p1"), { views: null, viewed: 0, saved: 0 });
});
