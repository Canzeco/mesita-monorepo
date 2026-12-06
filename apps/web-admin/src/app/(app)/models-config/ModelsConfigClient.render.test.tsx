import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Keeps the "use server" actions and their supabase-ef import out of the graph;
// a static render runs no handlers.
vi.mock("./actions", () => ({
  updateModelsConfig: vi.fn(),
  updateEnricherModelSettings: vi.fn(),
}));

import { ModelsConfigClient } from "./ModelsConfigClient";

const render = (props: Parameters<typeof ModelsConfigClient>[0]) =>
  renderToStaticMarkup(<ModelsConfigClient {...props} />);

const radiosIn = (html: string) => (html.match(/role="radio"/g) ?? []).length;

// MVP test rule: only the live-config guard stays. A failed load must never
// draw a default the operator could save over the live config.
describe("Models page (MESITA-2126)", () => {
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
