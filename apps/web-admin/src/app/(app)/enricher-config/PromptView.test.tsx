import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PromptView } from "./blocks";
import type { CrenupPrompt } from "./actions";

// The prompt disclosure exists so an operator can read what a model is TOLD.
// Two ways it could fail them: showing a prompt that is not the one being sent
// (covered in supabase `_shared/enrich/crenup-prompts.test.ts`, where the constants
// live), and LOOKING editable when it is not. This file pins the second.

const SCOUT: CrenupPrompt = {
  key: "scout",
  fn: "2 · Serp",
  agent: "Scout",
  label: "SERP Summary",
  vendor: "Perplexity Agent",
  vendorNote: "One Perplexity Agent call. The preset is the Search model on Models.",
  writes: "The SERP Summary: soft web context only.",
  instructions: "You are a research assistant that writes ONE short paragraph.",
  input: 'Research the place "{place name}" in {street, zone, city}.',
};

const render = (prompt: CrenupPrompt, preset?: string) =>
  renderToStaticMarkup(<PromptView prompt={prompt} preset={preset} />);

describe("PromptView", () => {
  it("never renders an editable control — a field that discards keystrokes is the bug", () => {
    const html = render(SCOUT);
    // The Images prompts on this same page ARE editable textareas. A read-only
    // prompt must not borrow their shape.
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("contenteditable");
    // And it must say so in words, not only in styling.
    expect(html).toContain("read-only");
  });
});
