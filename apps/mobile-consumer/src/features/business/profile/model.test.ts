import type { ProfilePlace } from "./api";
import { buildPatch, placeToForm } from "./model";

// Unwanted writes (MVP test rule): the save sends only what the owner changed,
// so a field nobody touched stays Enrich's.

const limits = { placeNameMax: 80, descriptionMax: 500, tagsPerPlaceMax: 20, familiesPerPlaceMax: 7, photosMax: 10 };
const place = {
  id: "p1",
  name: "Casa",
  description: "Tacos",
  tags: ["terrace"],
  family_keys: ["tacos"],
  phone: "+5281",
  hours: { monday: [{ open: "09:00", close: "21:00" }] },
  website_url: "https://casa.mx",
  photos: ["https://a/1.jpg", "https://a/2.jpg"],
  profile_photo_pick: null,
} as unknown as ProfilePlace;

describe("buildPatch", () => {
  it("is clean when nothing changed", () => {
    const f = placeToForm(place);
    expect(buildPatch("p1", f, placeToForm(place), limits)).toEqual({ kind: "clean" });
  });

  it("sends only the Basics key that changed", () => {
    const saved = placeToForm(place);
    const r = buildPatch("p1", { ...saved, description: "Tacos al pastor" }, saved, limits);
    expect(r).toEqual({ kind: "patch", patch: { id: "p1", description: "Tacos al pastor" } });
  });

  it("trims to the limits and sends a blank name as null", () => {
    const saved = placeToForm(place);
    const r = buildPatch("p1", { ...saved, name: "   ", family_keys: ["a", "b", "c", "d", "e", "f", "g", "h"] }, saved, limits);
    expect(r.kind === "patch" && r.patch).toEqual({ id: "p1", name: null, family_keys: ["a", "b", "c", "d", "e", "f", "g"] });
  });

  it("refuses a day with half a shift", () => {
    const saved = placeToForm(place);
    const f = { ...saved, hours: { ...saved.hours, tuesday: { closed: false, open: "10:00", close: "", more: [] } } };
    expect(buildPatch("p1", f, saved, limits)).toEqual({ kind: "invalid", day: "tuesday" });
  });

  it("never sends the read-only links", () => {
    const saved = placeToForm(place);
    const f = { ...saved, channels: { ...saved.channels, website_url: "" } };
    const r = buildPatch("p1", f, saved, limits);
    expect(r.kind === "patch" && r.patch.website_url).toBeNull();
    expect(r.kind === "patch" && "google_maps_url" in r.patch).toBe(false);
    expect(r.kind === "patch" && "foursquare_url" in r.patch).toBe(false);
  });

  it("sends the gallery only when it changed, trimmed to the limit", () => {
    const saved = placeToForm(place);
    const r = buildPatch("p1", { ...saved, photos: ["https://a/2.jpg", "https://a/1.jpg"] }, saved, { ...limits, photosMax: 1 });
    expect(r).toEqual({ kind: "patch", patch: { id: "p1", photos: ["https://a/2.jpg"] } });
  });

  it("sends the profile picture, null to follow the cover again", () => {
    const saved = { ...placeToForm(place), picture: "https://a/2.jpg" };
    expect(buildPatch("p1", { ...saved, picture: null }, saved, limits)).toEqual({ kind: "patch", patch: { id: "p1", profile_photo: null } });
    expect(buildPatch("p1", saved, saved, limits)).toEqual({ kind: "clean" });
  });
});
