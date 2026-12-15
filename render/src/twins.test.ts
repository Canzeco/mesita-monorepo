// Render's copies of supabase _shared helpers, pinned by the same table the
// supabase suite runs (_shared/guards/render-twins.fixture.json, render-twins.test.ts).
// A failure here means this copy drifted from its _shared twin: change both.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { INSTAGRAM_RESERVED, priceLevelFromGoogle } from "./channels.ts";
import { vectorLiteral } from "./embedding.ts";
import { capPresentation, PRESENTATION_MAX } from "./google-spine.ts";
import { closesAtFromPeriods, type GooglePeriod, weeklyHoursFromPeriods } from "./hours.ts";
import { defaultImageKnobs } from "./images.ts";
import { resolverInput } from "./links-resolver.ts";
import { openaiParams } from "./openai-params.ts";

type Fixture = {
  hours: { periods: GooglePeriod[] | null; expected: unknown }[];
  closesAtPeriods: { periods: GooglePeriod[] | null; timeZone: string | null; now: string; expected: string | null }[];
  priceLevel: { value: string | null; range: Parameters<typeof priceLevelFromGoogle>[1] | null; expected: number | null }[];
  instagramReserved: string[];
  vectorLiteral: { values: number[]; expected: string }[];
  imagePrompts: { analysis: string; sorting: string };
  resolverInput: { place: Parameters<typeof resolverInput>[0]; candidates: Parameters<typeof resolverInput>[1]; expected: string }[];
  openaiParams: { model: string; temperature?: number; maxTokens?: number; expected: Record<string, unknown> }[];
  presentation: { max: number; cases: { note: string; text: [string, number][]; expected: [string, number][] }[] };
};

/** Fixture text is [chunk, times] pairs, so a 2,300-character case stays one line. */
const build = (parts: [string, number][]) => parts.map(([s, n]) => s.repeat(n)).join("");

const fixture = JSON.parse(
  readFileSync(new URL("../../supabase/supabase/functions/_shared/guards/render-twins.fixture.json", import.meta.url), "utf8"),
) as Fixture;

test("twin: resolverInput matches _shared/enrich/enrich-channel-discovery.ts", () => {
  for (const c of fixture.resolverInput) assert.equal(resolverInput(c.place, c.candidates), c.expected);
});

test("twin: weeklyHoursFromPeriods matches _shared/enrich/enrich-google-hours.ts", () => {
  for (const c of fixture.hours) {
    assert.deepEqual(weeklyHoursFromPeriods(c.periods ?? undefined), c.expected, JSON.stringify(c.periods));
  }
});

test("twin: closesAtFromPeriods matches _shared/enrich/enrich-google-hours.ts", () => {
  for (const c of fixture.closesAtPeriods) {
    assert.equal(closesAtFromPeriods(c.periods ?? undefined, c.timeZone, new Date(c.now)), c.expected, JSON.stringify(c));
  }
});

test("twin: priceLevelFromGoogle matches _shared/enrich/enrich-google-basics-normalizers.ts", () => {
  for (const c of fixture.priceLevel) {
    assert.equal(priceLevelFromGoogle(c.value ?? undefined, c.range ?? undefined), c.expected, JSON.stringify(c));
  }
});

test("twin: vectorLiteral matches _shared/integrations/openai/embeddings-vector.ts", () => {
  for (const c of fixture.vectorLiteral) assert.equal(vectorLiteral(c.values), c.expected);
});

test("twin: INSTAGRAM_RESERVED matches _shared/integrations/apify/apify.ts", () => {
  assert.deepEqual([...INSTAGRAM_RESERVED], fixture.instagramReserved);
});

test("twin: default image prompts match _shared/enrich/enrichment-config.ts", () => {
  const knobs = defaultImageKnobs();
  assert.equal(knobs.imageAnalysisPrompt, fixture.imagePrompts.analysis);
  assert.equal(knobs.imageSortingPrompt, fixture.imagePrompts.sorting);
});

test("twin: capPresentation and PRESENTATION_MAX match _shared/discovery/presentation-cap.ts", () => {
  assert.equal(PRESENTATION_MAX, fixture.presentation.max);
  for (const c of fixture.presentation.cases) {
    assert.equal(capPresentation(build(c.text)), build(c.expected), c.note);
  }
});

test("twin: openaiParams matches _shared/integrations/openai/openai-params.ts (MESITA-3945)", () => {
  for (const c of fixture.openaiParams) {
    assert.deepEqual(openaiParams(c.model, { temperature: c.temperature, maxTokens: c.maxTokens }), c.expected, c.model);
  }
});
