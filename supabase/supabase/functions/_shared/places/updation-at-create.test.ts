import { assertEquals } from "jsr:@std/assert@1";
import { anyAtCreate, updationAtCreate } from "./updation-at-create.ts";

Deno.test("first after 0 views runs the level at create (MESITA-5285)", () => {
  const cfg = {
    enrichRequestThreshold: 10,
    updateEnabled: true,
    updateFirstAfterViews: 10,
    reviewsUpdateEnabled: true,
    reviewsUpdateFirstAfterViews: 50,
  };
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

Deno.test("a switched-off Update never runs at create (MESITA-5288)", () => {
  const due = updationAtCreate({
    enrichRequestThreshold: 10,
    updateEnabled: false,
    updateFirstAfterViews: 0,
    reviewsUpdateEnabled: false,
    reviewsUpdateFirstAfterViews: 0,
  });
  assertEquals(anyAtCreate(due), false);
});
