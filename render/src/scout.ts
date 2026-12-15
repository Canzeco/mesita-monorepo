// Step 2, the Scout: one Perplexity Agent call that reads the web about the
// place, run before Links. It writes two notes (MESITA-6271): `identity` tells
// the Resolver which business this is, and `summary` is what the write's
// Presentation reads in the SERP slot. Soft context only: neither reaches the
// place row, and neither is the source of a URL.
//
// The instructions and the per-place message ride on the job, built by the
// Edge Function from the same constant and builder admin Enrichment renders
// (supabase/.../_shared/enrich/enrich-serp.ts), so the console shows what Perplexity
// receives.

import { callAgent } from "./perplexity.ts";
import { completed, failed, type StepReport } from "./steps.ts";

const SERP_SCHEMA = {
  type: "object",
  properties: {
    identity: { type: ["string", "null"] },
    summary: { type: ["string", "null"] },
  },
};

/** The prompt asks for at most 100 words of summary; the agent can drift. */
export const SCOUT_WORD_CAP = 110;
/** The prompt asks for at most 60 words of identity. */
export const IDENTITY_WORD_CAP = 70;

/** A note cut to `cap` words; blank or the word "null" is null. */
export function capSummary(raw: unknown, cap: number = SCOUT_WORD_CAP): string | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.toLowerCase() === "null") return null;
  return text.split(/\s+/).slice(0, cap).join(" ");
}

/** Runs the Scout on the job's message. A missing key or instructions, or no
 *  answer, fails the step; an answer with neither note is a result. */
export async function scoutPlace(opts: {
  input: string;
  instructions?: string;
  preset?: string;
  perplexityKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ identity: string | null; summary: string | null; report: StepReport }> {
  const key = opts.perplexityKey?.trim() ?? "";
  const instructions = opts.instructions?.trim() ?? "";
  if (!key) return { identity: null, summary: null, report: failed("Render is missing PERPLEXITY_KEY, so the Scout did not run.") };
  if (!instructions) return { identity: null, summary: null, report: failed("The job carried no Scout instructions.") };
  const res = await callAgent({
    apiKey: key,
    input: opts.input,
    instructions,
    preset: opts.preset?.trim() || "pro-search",
    maxSteps: 6,
    schema: SERP_SCHEMA,
    tag: "scout",
    fetchImpl: opts.fetchImpl,
  });
  if (!res) return { identity: null, summary: null, report: failed("The Scout did not answer.") };
  const identity = capSummary(res.answer.identity, IDENTITY_WORD_CAP);
  const summary = capSummary(res.answer.summary);
  if (!identity && !summary) {
    return { identity: null, summary: null, report: completed("The Scout found nothing reliable on the web.") };
  }
  const words = [identity, summary].filter(Boolean).join(" ").split(/\s+/).length;
  return { identity, summary, report: completed(`The Scout wrote ${words} words of web context.`) };
}
