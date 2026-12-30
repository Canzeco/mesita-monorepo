import { assertEquals } from "jsr:@std/assert@1";
import { fetchPlaceProfileStats } from "./place-activity-stats.ts";

// MESITA-8117: views are the card seen on a screen, every source added up;
// opens (`viewed`) are place_view_counts; likes stay one per member.
Deno.test("fetchPlaceProfileStats counts views, opens and likes apart", async () => {
  const calls: string[] = [];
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
      assertEquals(table, "place_activity");
      return {
        select(_cols: string, opts: { count: string; head: boolean }) {
          assertEquals(opts.count, "exact");
          assertEquals(opts.head, true);
          return {
            eq(col: string, val: string) {
              calls.push(`${col}=${val}`);
              return {
                eq(col2: string, kind: string) {
                  calls.push(`${col2}=${kind}`);
                  return {
                    eq(col3: string, quiet: boolean) {
                      calls.push(`${col3}=${quiet}`);
                      return Promise.resolve({ count: 1, error: null });
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const stats = await fetchPlaceProfileStats(admin as never, "p1");
  assertEquals(stats, { views: 42, viewed: 3, saved: 1 });
  assertEquals(calls, ["place_id=p1", "kind=saved", "quiet=false"]);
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
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ eq: () => Promise.resolve({ count: 0, error: null }) }) }) }),
    }),
  };
  assertEquals(await fetchPlaceProfileStats(admin as never, "p1"), { views: 0, viewed: 0, saved: 0 });
  failed = true;
  assertEquals(await fetchPlaceProfileStats(admin as never, "p1"), { views: null, viewed: 0, saved: 0 });
});
