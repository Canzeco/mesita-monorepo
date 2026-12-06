// MVP test rule (MESITA-2600): only the EF contract guard stays; UI pins were removed (MESITA-2601).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SearchResultsPanel } from "@/components/consumer/search/SearchResultsPanel";
import {
  ANCHOR_DROP_KM,
  anchorPlaceFromPrediction,
  anchorSurvivesReload,
  catalogIsStale,
  prependAnchorPlace,
} from "@/components/consumer/search/search-utils";
import type { Place } from "@/lib/api/places";
import type { PlacePrediction } from "@/lib/api/place-search";

const RAIL_PLACE = {
  id: "p1",
  slug: "cosmo",
  name: "Cosmo San Pedro",
  category: "Nightclub",
  price_level: 4,
  currency: "MXN",
  lat: 25.67,
  lng: -100.3,
  address: null,
  closes_at: null,
  phone: null,
  pitch: null,
  story: null,
  photos: [],
  website_url: null,
  instagram_url: null,
  facebook_url: null,
  whatsapp_url: null,
  opentable_url: null,
  uber_eats_url: null,
  google_maps_url: null,
  created_at: "2026-08-01T00:00:00Z",
} as Place;

describe("catalogIsStale", () => {
  const last = { lat: 25.5, lng: -100.3 };

  it("is false before the first fetch and for a 110 m nudge", () => {
    expect(catalogIsStale(null, last)).toBe(false);
    expect(catalogIsStale(last, { lat: 25.501, lng: -100.3 })).toBe(false);
  });

  it("is true after a couple of city blocks", () => {
    expect(catalogIsStale(last, { lat: 25.503, lng: -100.3 })).toBe(true);
  });
});

describe("a Location wears the location icon, never a place tone (MESITA-1404)", () => {
  it("speaks a Created place as a basic profile, never as not-enriched (MESITA-2154, MESITA-2298)", () => {
    const html = renderToStaticMarkup(
      <SearchResultsPanel
        query="strana"
        searching={false}
        searchError={null}
        predictions={[
          {
            placeId: "ChIJ-created",
            mainText: "Strana",
            secondaryText: "Monterrey",
            state: "web_listed",
            enriched: false,
            mesitaId: "m-created",
          },
          {
            // Enriched, yet not Premier: the row speaks the basic profile.
            // Premier is a paid tier, never enrichment (MESITA-2925).
            placeId: "ChIJ-enriched",
            mainText: "Casa",
            secondaryText: "Monterrey",
            state: "web_listed",
            enriched: true,
            mesitaId: "m-enriched",
          },
          {
            placeId: "ChIJ-premier",
            mainText: "Nectarworks",
            secondaryText: "Monterrey",
            state: "web_listed",
            enriched: false,
            boost_tier: 1,
            mesitaId: "m-premier",
          },
        ]}
        onPick={() => {}}
        onAction={() => {}}
      />,
    );
    expect(html).toContain("Strana, Monterrey, Basic Mesita profile");
    expect(html).toContain("Casa, Monterrey, Basic Mesita profile");
    expect(html).toContain("Nectarworks, Monterrey, Premier");
    expect(html).not.toContain("No profile yet");
    expect(html).not.toMatch(/enriched/i);
  });
});

describe("anchor helpers", () => {
  const GOOGLE_PICK: PlacePrediction = {
    placeId: "ChIJx",
    mainText: "Taquería Nueva",
    secondaryText: "Calle Falsa 123",
    state: "not_in_mesita",
    lat: 25.66,
    lng: -100.31,
  };

  it("anchorPlaceFromPrediction mirrors the Google-stub shape", () => {
    const stub = anchorPlaceFromPrediction(GOOGLE_PICK)!;
    expect(stub.id).toBe("g:ChIJx");
    expect(stub.slug).toBe("ChIJx");
    expect(stub.google_place_id).toBe("ChIJx");
    expect(stub.googleOnly).toBe(true);
    expect(stub.from_google).toBe(true);
    expect(stub.name).toBe("Taquería Nueva");
    expect(stub.photos).toEqual([]);
  });

  it("a Google-only Text Search pick's draft carries its card (MESITA-2325)", () => {
    const stub = anchorPlaceFromPrediction({
      ...GOOGLE_PICK,
      card: {
        id: "g:other",
        category: "taco_restaurant",
        category_label: "Taco restaurant",
        price_level: 1,
        google_stars_overall: 4.7,
        google_review_count: 320,
        open_now: true,
        phone: "+52 81 1234 5678",
        google_maps_url: "https://maps.google.com/?cid=9",
        lat: 0,
        lng: 0,
      },
    })!;
    expect(stub.id).toBe("g:ChIJx");
    expect(stub.lat).toBe(GOOGLE_PICK.lat);
    expect(stub.category_label).toBe("Taco restaurant");
    expect(stub.price_level).toBe(1);
    expect(stub.google_review_count).toBe(320);
    expect(stub.open_now).toBe(true);
    expect(stub.phone).toBe("+52 81 1234 5678");
    expect(stub.google_maps_url).toBe("https://maps.google.com/?cid=9");
  });

  it("a Mesita pick never draws an http photo (next/image would crash the page)", () => {
    const row = anchorPlaceFromPrediction({
      ...GOOGLE_PICK,
      state: "web_listed",
      mesitaId: "m-1",
      card: {
        photos: ["http://legacy.example/a.jpg", "https://cdn.example/b.jpg"],
      },
    })!;
    expect(row.photos).toEqual(["https://cdn.example/b.jpg"]);
  });

  it("anchorPlaceFromPrediction keeps Mesita identity for stamped rows", () => {
    const row = anchorPlaceFromPrediction({
      ...GOOGLE_PICK,
      state: "web_listed",
      mesitaId: "m-1",
      mesitaSlug: "taqueria-nueva",
      enriched: true,
    })!;
    expect(row.id).toBe("m-1");
    expect(row.slug).toBe("taqueria-nueva");
    expect(row.enriched).toBe(true);
    expect(row.googleOnly).toBeUndefined();
  });

  it("anchorPlaceFromPrediction refuses a row without coordinates", () => {
    expect(
      anchorPlaceFromPrediction({ ...GOOGLE_PICK, lat: null, lng: null }),
    ).toBe(null);
    expect(
      anchorPlaceFromPrediction({
        ...GOOGLE_PICK,
        lat: undefined,
        lng: undefined,
      }),
    ).toBe(null);
  });

  it("prependAnchorPlace: inside the N stays N unique, outside becomes N + 1", () => {
    const a = { ...RAIL_PLACE, id: "a" } as Place;
    const b = { ...RAIL_PLACE, id: "b" } as Place;
    const outside = { ...RAIL_PLACE, id: "c" } as Place;
    // Outside the capped set: 21 is correct, not a bug.
    expect(prependAnchorPlace([a, b], outside).map((p) => p.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
    // Inside it: the catalog's own richer row wins the front slot.
    const richer = {
      ...RAIL_PLACE,
      id: "b",
      photos: ["https://x/p.jpg"],
    } as Place;
    const woven = prependAnchorPlace([a, richer], b);
    expect(woven.map((p) => p.id)).toEqual(["b", "a"]);
    expect(woven[0].photos).toEqual(["https://x/p.jpg"]);
    expect(prependAnchorPlace([a, b], null)).toEqual([a, b]);
  });

  it("prependAnchorPlace joins a stub to the catalog row on the Google spine", () => {
    const stub = anchorPlaceFromPrediction(GOOGLE_PICK)!;
    const catalogStub = {
      ...RAIL_PLACE,
      id: "g:ChIJx",
      slug: "ChIJx",
      googleOnly: true,
      from_google: true,
    } as Place;
    const woven = prependAnchorPlace(
      [{ ...RAIL_PLACE, id: "a" } as Place, catalogStub],
      stub,
    );
    expect(woven.map((p) => p.id)).toEqual(["g:ChIJx", "a"]);
  });

  it("anchorSurvivesReload keeps its own load and drops real travel", () => {
    const at = { lat: 25.66, lng: -100.31 };
    expect(anchorSurvivesReload(at, { lat: 25.66, lng: -100.31 })).toBe(true);
    // Under the 0.5 km drag-reload floor, so a pick's own load never clears.
    expect(ANCHOR_DROP_KM).toBeLessThan(0.5);
    expect(anchorSurvivesReload(at, { lat: 25.7, lng: -100.31 })).toBe(false);
    expect(anchorSurvivesReload({ lat: null, lng: null }, at)).toBe(false);
  });
});
