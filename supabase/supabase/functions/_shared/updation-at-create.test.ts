import { assertEquals } from "jsr:@std/assert@1";
import { anyAtCreate, updationAtCreate } from "./updation-at-create.ts";

Deno.test("first after 0 views runs the level at create (MESITA-5285)", () => {
  const cfg = { enrichRequestThreshold: 10, updateFirstAfterViews: 10, reviewsUpdateFirstAfterViews: 50 };
  assertEquals(anyAtCreate(updationAtCreate(cfg)), false);
  assertEquals(updationAtCreate({ ...cfg, enrichRequestThreshold: 0 }), {
    deepEnrich: true,
    fastUpdate: false,
    deepUpdate: false,
  });
  assertEquals(updationAtCreate({ ...cfg, updateFirstAfterViews: 0, reviewsUpdateFirstAfterViews: 0 }), {
    deepEnrich: false,
    fastUpdate: true,
    deepUpdate: true,
  });
});
