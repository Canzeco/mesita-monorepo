import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, FEED_BOUNDS } from "./catalog";

// Keeps the "use server" actions.ts out of the graph; never called (static
// render runs no effects).
vi.mock("./actions", () => ({
  getDiscoveryConfig: vi.fn(),
  updateDiscoveryConfig: vi.fn(),
}));

import { FEED_KEYS, FEEDS } from "./discovery-feeds";
import { FeedsBox } from "./FeedsBox";
import { MapDisplayBox } from "./MapDisplayBox";
import { SearchbarsBox } from "./SearchbarsBox";

const seed = { initialConfig: DEFAULT_CONFIG, initialUpdatedAt: null, loadError: null };
const render = (node: React.ReactElement) => renderToStaticMarkup(node);

// Discovery is one page of cards (MESITA-4454); each card saves only its own
// slices (actions.test.ts). This pins the one knob-honesty rule: a number the
// server reads is an editable box. Copy and layout are never pinned (the MVP
// test rule).
describe("the feed table edits every number the server reads (MESITA-7432)", () => {
  it("shows ten boxes on each of the five rows, and nothing on the page says Not wired", () => {
    const html = render(<FeedsBox {...seed} />);
    for (const feed of FEED_KEYS) {
      const boxes = html.split(`aria-label="${FEEDS[feed].name}, `).length - 1;
      expect(boxes).toBe(Object.keys(FEED_BOUNDS).length);
    }
    const page = [html, render(<MapDisplayBox {...seed} />), render(<SearchbarsBox {...seed} />)].join("");
    expect(page).not.toContain("Not wired");
  });
});
