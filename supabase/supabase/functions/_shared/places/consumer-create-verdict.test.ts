import { assertEquals } from "jsr:@std/assert@1";
import { addVerdict } from "./consumer-create-verdict.ts";
import { normalizeEnrichmentConfig } from "../enrich/enrichment-config.ts";

// MESITA-4681: who may add a place, the one answer the preview and Create share.
// The free path: charging off.
const config = normalizeEnrichmentConfig({ enrichConsumerCreatePaid: false });
const ok = { signedIn: true, reviewCount: 88, categoryAllowed: true, config };

Deno.test("the Create gates default to 10 reviews and allowed categories only", () => {
  assertEquals(config.enrichConsumerMinGoogleReviews, 10);
  assertEquals(config.enrichAllowAnyGoogleCategory, false);
});

Deno.test("an anonymous visitor never adds a place", () => {
  const v = addVerdict({ ...ok, signedIn: false });
  assertEquals([v.canAdd, v.code], [false, "sign_in"]);
});

Deno.test("fewer Google reviews than the minimum refuses", () => {
  assertEquals(addVerdict({ ...ok, reviewCount: 9 }).code, "below_min_reviews");
  assertEquals(addVerdict({ ...ok, reviewCount: null }).code, "below_min_reviews");
  assertEquals(addVerdict({ ...ok, reviewCount: 10 }).canAdd, true);
});

Deno.test("a category Atlas does not allow refuses unless the switch allows any", () => {
  assertEquals(addVerdict({ ...ok, categoryAllowed: false }).code, "category_not_on_mesita");
  const any = { ...config, enrichAllowAnyGoogleCategory: true };
  assertEquals(addVerdict({ ...ok, categoryAllowed: false, config: any }).canAdd, true);
});

Deno.test("a free add has no count limit (MESITA-6315)", () => {
  const v = addVerdict(ok);
  assertEquals([v.canAdd, v.code, v.message], [true, null, "Adding this place to Mesita is free."]);
});

Deno.test("every verdict carries its line as a code and numbers, for the guest's language (MESITA-5899)", () => {
  const pick = (v: ReturnType<typeof addVerdict>) => [v.reason, v.values];
  assertEquals(pick(addVerdict({ ...ok, signedIn: false })), ["sign_in", {}]);
  assertEquals(pick(addVerdict({ ...ok, reviewCount: 2 })), ["below_min_reviews", { min: 10 }]);
  assertEquals(pick(addVerdict({ ...ok, categoryAllowed: false })), ["category_not_on_mesita", {}]);
  assertEquals(
    pick(addVerdict({ ...ok, placeRulesRefusal: { code: "below_min_rating", reason: "x", min: 4.2 } })),
    ["below_min_rating", { min: 4.2 }],
  );
  assertEquals(pick(addVerdict(ok)), ["free", {}]);
  const paid = normalizeEnrichmentConfig({ enrichConsumerCreatePaid: true, enrichConsumerCreatePriceCents: 100 });
  assertEquals(pick(addVerdict({ ...ok, config: paid })), ["paid", { price: "US$1" }]);
});
