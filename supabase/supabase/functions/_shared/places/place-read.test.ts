import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flattenPlaceRow, placeFilterColumn, placeSelect, readPlaces } from "./place-read.ts";

Deno.test("placeSelect embeds only the 1:1 tables a column needs, !inner", () => {
  assertEquals(placeSelect(["id", "name"]), "id, name");
  assertEquals(placeSelect(["state", "business_state"]), "state:status, business_state:business_status");
  assertEquals(
    placeSelect(["id", "google_name", "enriched_at"]),
    "id, place_google!inner(google_name), place_enrichment!inner(enriched_at)",
  );
});

Deno.test("placeSelect reads photos for the computed profile_photo, not in raw mode", () => {
  assertEquals(placeSelect(["profile_photo"]), "profile_photo, photos");
  assertEquals(placeSelect(["profile_photo"], { raw: true }), "profile_photo");
});

Deno.test("an unknown column is refused before any query", () => {
  assertThrows(() => placeSelect(["nope"]), Error, "unknown place column nope");
});

Deno.test("filters name the table that holds the column, and the renamed columns' database names", () => {
  assertEquals(placeFilterColumn("slug"), "slug");
  assertEquals(placeFilterColumn("state"), "status");
  assertEquals(placeFilterColumn("content_state"), "content_status");
  assertEquals(placeFilterColumn("google_place_id"), "place_google.google_place_id");
  assertEquals(placeFilterColumn("reservations_enabled"), "place_settings.reservations_enabled");
});

Deno.test("flattenPlaceRow merges the embeds and answers the profiles view's two computed columns", () => {
  const raw = {
    id: "p1",
    family_keys: [],
    profile_photo: null,
    photos: ["a.jpg", "b.jpg"],
    place_google: { google_name: "G" },
  };
  assertEquals(flattenPlaceRow(raw, ["id", "google_name", "family_keys", "profile_photo"]), {
    id: "p1",
    google_name: "G",
    family_keys: ["undefined"],
    profile_photo: "a.jpg",
  });
  assertEquals(flattenPlaceRow(raw, ["family_keys", "profile_photo"], { raw: true }), {
    family_keys: [],
    profile_photo: null,
  });
});

Deno.test("readPlaces sends one places query with the filter's table embedded", async () => {
  const sent: unknown[][] = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["eq", "in", "order", "limit", "maybeSingle"]) {
    builder[m] = (...args: unknown[]) => (sent.push([m, ...args]), builder);
  }
  builder.then = (resolve: (v: unknown) => void) =>
    resolve({ data: { id: "p1", name: "N", place_google: { google_place_id: "g" } }, error: null });
  const client = {
    from: (t: string) => ({ select: (s: string) => (sent.push(["from", t, s]), builder) }),
  } as unknown as SupabaseClient;
  const res = await readPlaces(client, "id, name").eq("google_place_id", "g").maybeSingle();
  assertEquals(sent[0], ["from", "places", "id, name, place_google!inner(place_id)"]);
  assertEquals(sent[1], ["eq", "place_google.google_place_id", "g"]);
  assertEquals(res.data, { id: "p1", name: "N" });
});

Deno.test("guestVisible: a service-role read keeps only the places a guest may see (MESITA-6247)", async () => {
  const sent: unknown[][] = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["eq", "in", "maybeSingle"]) {
    builder[m] = (...args: unknown[]) => (sent.push([m, ...args]), builder);
  }
  builder.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
  const client = {
    from: (t: string) => ({ select: (s: string) => (sent.push(["from", t, s]), builder) }),
  } as unknown as SupabaseClient;
  await readPlaces(client, "id, google_name", { guestVisible: true }).in("id", ["p1"]);
  assertEquals(sent[1], ["eq", "status", "active"]);
  sent.length = 0;
  await readPlaces(client, "id, google_name").in("id", ["p1"]);
  assertEquals(sent.some((c) => c[0] === "eq"), false);
});
