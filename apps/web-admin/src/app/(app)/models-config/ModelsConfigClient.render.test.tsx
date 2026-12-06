import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Keeps the "use server" actions and their supabase-ef import out of the graph;
// a static render runs no handlers.
vi.mock("./actions", () => ({
  updateModelsConfig: vi.fn(),
  updateEnricherModelSettings: vi.fn(),
}));

import { ModelsConfigClient } from "./ModelsConfigClient";
import { coerceModelsConfig, type EnricherModelSettings } from "./types";

const ENRICHER: EnricherModelSettings = {
  perplexityPreset: "pro-search",
};

const render = (props: Parameters<typeof ModelsConfigClient>[0]) =>
  renderToStaticMarkup(<ModelsConfigClient {...props} />);

const radiosIn = (html: string) => (html.match(/role="radio"/g) ?? []).length;

describe("Models page (MESITA-2126)", () => {
  const html = render({
    initialConfig: coerceModelsConfig({ embeddings: { model: "text-embedding-3-small" } }),
    initialEnricher: ENRICHER,
    initialUpdatedAt: "2026-12-04T10:00:00.000Z",
    loadError: null,
  });

  it("names four jobs; only the two with a choice label a control (MESITA-6005)", () => {
    for (const label of ["Discovery chat", "Enricher web search"]) {
      expect(html).toContain(`>${label}</label>`);
    }
    for (const name of ["Enricher writing", "Enricher photos"]) {
      expect(html).toContain(`>${name}</p>`);
      expect(html).not.toContain(`>${name}</label>`);
    }
    expect(html).toContain("Memo, the chat on Home › Chat.");
  });

  it("names the one Enricher model with its price, no choice (MESITA-3966)", () => {
    expect(html).toContain("gpt-6-luna · ~US$0.0015 per place");
    expect(html).toContain("gpt-6-luna · ~US$0.0007 per photo");
    expect(html).not.toContain("gpt-4o");
    expect(radiosIn(html)).toBe(0);
  });

  it("shows the fixed models read-only", () => {
    expect(html).toContain("Not editable here");
    expect(html).toContain("Place search index");
    expect(html).toContain("text-embedding-3-small");
    expect(html).toContain("Enricher sorting and tagging");
  });

  it("no longer asks the dead questions", () => {
    expect(html).not.toContain("Edge Functions");
    expect(html).not.toContain("Ojo");
    expect(html).not.toContain("Visits");
    expect(html).not.toContain("high (=std)");
    expect(html).not.toContain("web answers");
  });

  it("shows a stored model that is off the list as current", () => {
    const off = render({
      initialConfig: coerceModelsConfig({ memo: { model: "gpt-4.5-preview" } }),
      initialEnricher: ENRICHER,
      initialUpdatedAt: "2026-12-04T10:00:00.000Z",
      loadError: null,
    });
    expect(off).toContain("gpt-4.5-preview (current, not in list)");
  });

  it("shows unavailable, never a default, when the load failed", () => {
    const failed = render({ initialConfig: null, initialEnricher: null, initialUpdatedAt: null, loadError: "EF down" });
    expect(failed).toContain("EF down");
    expect(failed).toContain("unavailable");
    expect(failed).not.toContain("gpt-6-luna");
    expect(failed).not.toContain("text-embedding");
    expect(failed).not.toContain("<select");
    expect(radiosIn(failed)).toBe(0);
  });
});
