import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "./catalog";

// Keeps the "use server" actions.ts out of the graph; never called (static
// render runs no effects).
vi.mock("./actions", () => ({
  getDiscoveryConfig: vi.fn(),
  updateDiscoveryConfig: vi.fn(),
}));

import { MapDisplayBox, FeedsBox, LanesBox, SearchbarsBox } from "./PipelineBoxes";

const seed = { initialConfig: DEFAULT_CONFIG, initialUpdatedAt: null, loadError: null };
const render = (node: React.ReactElement) => renderToStaticMarkup(node);

// Discovery is one page of five cards (MESITA-4454); each card saves only
// its own slices (actions.test.ts). This pins the one knob-honesty rule: a
// control that saves but changes nothing says Not wired. Copy and layout are
// never pinned (the MVP test rule).
describe("only Lanes' Buy Credits and Pay Bill rows read Not wired (MESITA-3828, MESITA-5155)", () => {
  it("marks those two rows and no other card", () => {
    const html = render(<LanesBox {...seed} />);
    // Per row (Buy Credits, Pay Bill): the KnobState chip + the Effect
    // column's own line, × 2 rows, plus the "How it works" note said twice.
    expect(html.match(/Not wired/g)?.length).toBe(2 * 2 + 2);
    const page = [
      render(<FeedsBox {...seed} />),
      render(<MapDisplayBox {...seed} />),
      render(<SearchbarsBox {...seed} />),
    ].join("");
    expect(page).not.toContain("Not wired");
  });
});
