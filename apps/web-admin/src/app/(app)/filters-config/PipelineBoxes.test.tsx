import { RANKING_FAQS } from "./faqs";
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
describe("the ranking FAQs draw the runtime model (MESITA-2338, MESITA-5280)", () => {
  const how = () => render(<>{RANKING_FAQS.map((f) => <div key={f.q}>{f.a}</div>)}</>);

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

  it("only Lanes' Buy Credits and Pay Bill rows show Not wired, their score read-only (MESITA-3828, MESITA-5155)", () => {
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

describe("Lanes shows every lane row, Feeds every feed row (MESITA-4454, MESITA-5151)", () => {
  it("Lanes offers no field the server forces, and a Batch size first on every lane (C1, L-1, MESITA-5262)", () => {
    const html = render(<LanesBox {...seed} />);
    // Nearby and Popular Organic × 4 (half, distance, Google, Foursquare),
    // Nearby and Popular Inorganic × 5 (+ Premier), Map Organic × 2 and Map
    // Inorganic × 3 (no distance on the Map). Eight lanes since MESITA-5312,
    // but Buy Credits and Pay Bill are Not wired (MESITA-5155): only their
    // Batch size is a field, every other number read-only.
    // Every other lane adds its Timing exponent (MESITA-5242, MESITA-5250):
    // + 6, and every lane its Batch size (MESITA-5262): + 8. No Size column
    // (MESITA-5276: the Map's pins and marks are in Feeds). Every wired lane
    // adds its Stars exponent (MESITA-5510): + 6.
    expect(html.match(/<input/g)?.length).toBe(2 * 4 + 2 * 5 + 2 + 3 + 6 + 8 + 6);
    expect(html.indexOf(">Batch size<")).toBeLessThan(html.indexOf(">Half distance (km)<"));
    expect(html).not.toContain(">Size<");
    expect(html).not.toContain("Most pins shown");
    for (const name of [
      ">Nearby Organic<", ">Nearby Inorganic<", ">Popular Organic<", ">Popular Inorganic<",
      ">Map Organic<", ">Map Inorganic<", ">Buy Credits Inorganic<", ">Pay Bill Inorganic<", "½ at 0.5 km",
      "No distance on the Map", ">Lane<", "Not wired", "Not wired — only Batch size is read",
    ]) {
      expect(html).toContain(name);
    }
    expect(html).not.toContain("Local Favorites");
    expect(html).not.toContain("Foursquare factor");
  });

  it("Feeds is one card: the round's numbers in one line, a first-screen strip per feed, no Pay or Prepay row (MESITA-5172)", () => {
    const html = render(<FeedsBox {...seed} />);
    // The gap between ads + 2 Home temperatures (no Home Family since
    // MESITA-5181); the batches are in Lanes since MESITA-5262; the Map
    // section's pins and marks (MESITA-5276).
    expect(html.match(/<input/g)?.length).toBe(1 + 2 + 2);
    expect(html).toContain("Most pins shown");
    expect(html).toContain("Most marks shown (pins + dots)");
    for (const name of [
      "Batch sizes are in Lanes", "place between ads", "Home Nearby", "Home Popular", ">Map<",
      "Nearby Organic + Nearby Inorganic", "Map Organic + Map Inorganic · no distance", "20 · 10 ads",
      'aria-label="First screen: 10 Nearby, 10 ads"',
    ]) {
      expect(html).toContain(name);
    }
    expect(html).not.toContain("Home Family");
    // One table, no engineer words on the visible box (D3).
    expect(html.match(/<table/g)?.length).toBe(1);
    for (const word of ["Read by", "Organic lanes", "Inorganic lane", "Per weave", "between inorganic"]) {
      expect(html).not.toContain(word);
    }
    expect(html).not.toContain(">Prepay<");
  });
});
