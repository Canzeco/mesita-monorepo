import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "./catalog";
import { DISCOVERY_GATES, sourceByKey, sourcesFeedingSignal } from "./discovery-surface";

// Keeps the "use server" actions.ts out of the graph; never called (static
// render runs no effects).
vi.mock("./actions", () => ({
  getDiscoveryConfig: vi.fn(),
  updateDiscoveryConfig: vi.fn(),
}));

import {
  HowRankedCard,
  MapDisplayBox,
  FeedsBox,
  LanesBox,
  SearchbarsBox,
} from "./PipelineBoxes";

const seed = { initialConfig: DEFAULT_CONFIG, initialUpdatedAt: null, loadError: null };
const render = (node: React.ReactElement) => renderToStaticMarkup(node);

// Discovery is one page of five cards (MESITA-4454); each card saves only
// its own slices (actions.test.ts). These pin what the runtime model says,
// never copy or layout (the MVP test rule).
describe("the How places are ranked card draws the runtime model (MESITA-2338)", () => {
  const how = () => render(<HowRankedCard />);

  it("carries the Catalog's and the Map's gates, derived from the model", () => {
    const html = how();
    for (const gate of DISCOVERY_GATES) expect(html).toContain(gate.rule);
  });

  it("'Fed by' is derived from the sources' fields, never typed", () => {
    // Autocomplete gives no coordinates, so it can never feed Proximity.
    expect(sourcesFeedingSignal("catalog", "proximity")).toEqual(["mesita_places"]);
    expect(sourcesFeedingSignal("deep", "description_similarity")).toEqual(["mesita_places"]);
    expect(how()).toContain(`Fed by ${sourceByKey("mesita_places").label}.`);
  });

  it("nothing on the page shows Not wired: the only unwired source was Deep's, off the page (MESITA-3828)", () => {
    const page = [
      how(),
      render(<LanesBox {...seed} />),
      render(<FeedsBox {...seed} />),
      render(<MapDisplayBox {...seed} />),
      render(<SearchbarsBox {...seed} />),
    ].join("");
    expect(page).not.toContain("Not wired");
  });
});

describe("Lanes shows every lane row, Feeds every feed row (MESITA-4454, MESITA-5151)", () => {
  it("Lanes offers no field the server forces and no batch (C1, L-1)", () => {
    const html = render(<LanesBox {...seed} />);
    // Nearby and Popular × 4 (half, distance, Google, Foursquare), Premier
    // × 5 (+ Premier), Pay and Prepay × 6 (+ Offers). Batches are in Feeds.
    expect(html.match(/<input/g)?.length).toBe(2 * 4 + 5 + 2 * 6);
    for (const name of [">Nearby<", ">Popular<", ">Premier<", "Pay", "Prepay", "½ at 0.5 km", ">Lane<"]) {
      expect(html).toContain(name);
    }
    expect(html).not.toContain(">Batch<");
    expect(html).not.toContain("Local Favorites");
    expect(html).not.toContain("Foursquare factor");
  });

  it("Feeds has the four feeds, one batch per lane and Home's temperatures, no Pay or Prepay row (MESITA-5162)", () => {
    const html = render(<FeedsBox {...seed} />);
    // 3 lane batches + 3 Home temperatures + the cadence field.
    expect(html.match(/<input/g)?.length).toBe(3 + 3 + 1);
    for (const name of ["Home Nearby", "Home Popular", "Home Family", ">Map<", "Nearby + Popular", "no distance in the score", "20 places (10 organic + 10 inorganic)", "20 places (10 organic (5 Nearby + 5 Popular) + 10 inorganic)"]) {
      expect(html).toContain(name);
    }
    expect(html).not.toContain("Map Family");
    expect(html).not.toContain(">Prepay<");
  });
});
