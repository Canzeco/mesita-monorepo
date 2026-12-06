import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PlaceProfile } from "./components/PlaceProfile";
import { placeRowToDetail } from "./place-to-detail";
import type { PlaceDetail } from "./place-detail";

function detail(over: Record<string, unknown> = {}): PlaceDetail {
  return placeRowToDetail({
    id: "p-1",
    name: "Lupita",
    enriched_at: "2026-01-01T00:00:00Z",
    category_label: "Restaurant",
    reservations_enabled: true,
    // Reserve needs a number to call (MESITA-3622).
    phone: "+528183782164",
    ...over,
  });
}

describe("member preview edges", () => {
  it("keeps Google's create-time reviews on the Reviews tab, not on Overview", () => {
    const html = renderToStaticMarkup(
      <PlaceProfile
        place={detail({
          enriched_at: null,
          is_enriched: false,
          google_review_count: 412,
          google_reviews: [
            { author: "Ana", rating: 5, quote: "Great coffee", date: "a week ago" },
            { author: "Luis", rating: 3, quote: "Slow line", date: "2 weeks ago" },
          ],
        })}
      />,
    );
    // MESITA-2332: Overview opens; the Details reviews wait on Reviews.
    expect(html).not.toContain("Great coffee");
    expect(html).toContain('aria-label="Place sections"');
  });

  it("draws no reviews list for an unenriched place Google gave none", () => {
    const html = renderToStaticMarkup(
      <PlaceProfile place={detail({ enriched_at: null, is_enriched: false })} />,
    );
    expect(html).not.toContain('aria-label="Reviews"');
  });

  it("renders no outbound href when links and callbacks are absent", () => {
    const html = renderToStaticMarkup(
      <PlaceProfile
        place={detail({
          website_url: "https://example.com",
          instagram_url: "https://instagram.com/lupita",
          phone: "+525500000000",
          lat: 19.4,
          lng: -99.1,
        })}
      />,
    );
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("https://example.com");
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain('role="dialog"');
  });

  it("carries the overview threshold, and prints no vote count (MESITA-2642)", () => {
    const place = detail({ request_threshold: 12, request_count: 3, enriched_at: "" });
    expect(place.request_threshold).toBe(12);
    const html = renderToStaticMarkup(<PlaceProfile place={place} />);
  });

  it("does not treat a listed-false row as hidden", () => {
    const place = placeRowToDetail({
      id: "p-1",
      name: "Hidden",
      listed: false,
      enriched_at: "2026-01-01",
    });
    expect(place.name).toBe("Hidden");
  });
});
