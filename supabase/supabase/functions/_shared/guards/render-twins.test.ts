// Render (render/, Node) cannot import _shared, so it carries copies of a few
// pure helpers. One table, render-twins.fixture.json, pins both sides: this
// test runs it through _shared, render/src/twins.test.ts through Render's
// copies, so a change to either copy alone fails its own suite. Change a twin
// = change both copies and this fixture together.
import { assertEquals } from "jsr:@std/assert@1";
import fixture from "./render-twins.fixture.json" with { type: "json" };
import { closesAtFromPeriods, type GooglePeriod, weeklyHoursFromPeriods } from "../enrich/enrich-google-hours.ts";
import { type GooglePriceRange, priceLevelFromGoogle } from "../enrich/enrich-google-basics-normalizers.ts";
import { DEFAULT_IMAGE_ANALYSIS_PROMPT, DEFAULT_IMAGE_SORTING_PROMPT } from "../enrich/enrichment-config.ts";
import { INSTAGRAM_RESERVED } from "../integrations/apify/apify.ts";
import { vectorLiteral } from "../integrations/openai/embeddings-vector.ts";
import { capPresentation } from "../discovery/presentation-cap.ts";
import { ENRICH_FIELD_LIMITS } from "../enrich/enrich-field-limits.ts";
import { buildResolverInput } from "../enrich/enrich-channel-discovery.ts";
import { openaiParams } from "../integrations/openai/openai-params.ts";

/** Fixture text is [chunk, times] pairs, so a 2,300-character case stays one line. */
const build = (parts: [string, number][]) => parts.map(([s, n]) => s.repeat(n)).join("");

Deno.test("twin: the Resolver's message matches what Render sends", () => {
  for (const c of fixture.resolverInput) assertEquals(buildResolverInput(c.place, c.candidates), c.expected);
});

Deno.test("twin: weeklyHoursFromPeriods matches the Render fixture", () => {
  for (const c of fixture.hours) {
    assertEquals(weeklyHoursFromPeriods((c.periods ?? undefined) as GooglePeriod[] | undefined), c.expected, JSON.stringify(c.periods));
  }
});

Deno.test("twin: closesAtFromPeriods matches the Render fixture", () => {
  for (const c of fixture.closesAtPeriods) {
    assertEquals(
      closesAtFromPeriods((c.periods ?? undefined) as GooglePeriod[] | undefined, c.timeZone, new Date(c.now)),
      c.expected,
      JSON.stringify(c),
    );
  }
});

Deno.test("twin: priceLevelFromGoogle matches the Render fixture", () => {
  for (const c of fixture.priceLevel) {
    const got = priceLevelFromGoogle(c.value ?? undefined, (c.range ?? undefined) as GooglePriceRange | undefined);
    assertEquals(got, c.expected, JSON.stringify(c));
  }
});

Deno.test("twin: vectorLiteral matches the Render fixture", () => {
  for (const c of fixture.vectorLiteral) assertEquals(vectorLiteral(c.values), c.expected);
});

Deno.test("twin: INSTAGRAM_RESERVED matches the Render fixture", () => {
  assertEquals([...INSTAGRAM_RESERVED], fixture.instagramReserved);
});

Deno.test("twin: default image prompts match the Render fixture", () => {
  assertEquals(DEFAULT_IMAGE_ANALYSIS_PROMPT, fixture.imagePrompts.analysis);
  assertEquals(DEFAULT_IMAGE_SORTING_PROMPT, fixture.imagePrompts.sorting);
});

Deno.test("twin: capPresentation and its ceiling match the Render fixture", () => {
  assertEquals(ENRICH_FIELD_LIMITS.description.max, fixture.presentation.max);
  for (const c of fixture.presentation.cases) {
    const text = build(c.text as [string, number][]);
    assertEquals(capPresentation(text), build(c.expected as [string, number][]), c.note);
  }
});

Deno.test("twin: openaiParams shapes each model's call as Render does (MESITA-3945)", () => {
  for (const c of fixture.openaiParams) {
    assertEquals(openaiParams(c.model, { temperature: c.temperature, maxTokens: c.maxTokens }), c.expected, c.model);
  }
});
