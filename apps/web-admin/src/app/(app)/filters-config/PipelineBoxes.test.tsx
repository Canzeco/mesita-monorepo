import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "./catalog";

// Keeps the "use server" actions.ts out of the graph; never called (static
// render runs no effects).
vi.mock("./actions", () => ({
  getDiscoveryConfig: vi.fn(),
  updateDiscoveryConfig: vi.fn(),
}));

import { FeedsBox } from "./FeedsBox";
import { LanesBox } from "./LanesBox";
import { MapDisplayBox } from "./MapDisplayBox";
import { SearchbarsBox } from "./SearchbarsBox";

const seed = { initialConfig: DEFAULT_CONFIG, initialUpdatedAt: null, loadError: null };
const render = (node: React.ReactElement) => renderToStaticMarkup(node);

// Discovery is one page of five cards (MESITA-4454); each card saves only
// its own slices (actions.test.ts). This pins the one knob-honesty rule: a
// number the server reads is an editable box, and one it does not read is
// never an input. Copy and layout are never pinned (the MVP test rule).
describe("Buy Credits and Pay Bill edit exactly the four numbers their score reads (MESITA-6911)", () => {
  it("shows a box for each of the four on both rows, none for the rest, and no Not wired", () => {
    const html = render(<LanesBox {...seed} />);
    for (const lane of ["Buy Credits Inorganic", "Pay Bill Inorganic"]) {
      for (const knob of ["Batch size", "Half distance (km)", "Distance exponent", "Premier exponent", "Commerce exponent"]) {
        expect(html).toContain(`aria-label="${lane}, ${knob} (`);
      }
      for (const knob of ["Timing exponent", "Google exponent", "Google Stars exponent", "Foursquare exponent"]) {
        expect(html).not.toContain(`aria-label="${lane}, ${knob} (`);
      }
    }
    const page = [
      html,
      render(<FeedsBox {...seed} />),
      render(<MapDisplayBox {...seed} />),
      render(<SearchbarsBox {...seed} />),
    ].join("");
    expect(page).not.toContain("Not wired");
  });
});
