// Regression guard: savePlaceData must accept the payload fetchGoogleBasics
// actually produces.
//
// MESITA-1011 made `place_profiles.name` a GENERATED column and dropped `name` from
// the GoogleBasics type — but left savePlaceData validating `place.name`.
// Every create path (admin, business, consumer) 400'd with
// "place.name is required" for 11 days. Nothing caught it:
//   * PlacePayload marks both keys optional, so tsc sees no error;
//   * the `deno check` CI job is non-blocking anyway;
//   * place-name-writes.test.ts scans for name WRITES, not name READS.
//
// So this pins the READ side: the create spine is google_place_id +
// google_name, and a GoogleBasics-shaped payload must reach the inserts.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { savePlaceData } from "../places/save-place.ts";

// Minimal chainable Supabase stub. select/eq/insert return `this`; the
// terminal maybeSingle/single answer per table. Records the rows written so
// the test can assert what actually lands.
function stubClient(): {
  // deno-lint-ignore no-explicit-any
  admin: any;
  writes: Record<string, Record<string, unknown>>;
} {
  const writes: Record<string, Record<string, unknown>> = {};
  const builder = (table: string) => {
    let pending: Record<string, unknown> | null = null;
    const self = {
      select: () => self,
      eq: () => self,
      delete: () => self,
      insert: (row: Record<string, unknown>) => {
        writes[table] = row;
        pending = row;
        return self;
      },
      // The 1:1 rows exist from birth; writePlace updates them (MESITA-5494).
      update: (row: Record<string, unknown>) => {
        writes[table] = { ...(writes[table] ?? {}), ...row };
        return self;
      },
      then: (resolve: (v: unknown) => void) => resolve({ data: null, error: null }),
      maybeSingle: () => {
        // No existing place, no slug collision, no app_config row.
        return Promise.resolve({ data: null, error: null });
      },
      single: () => {
        if (table === "places") {
          return Promise.resolve({
            data: {
              id: "place-uuid-1",
              slug: (pending?.slug as string) ?? "",
              state: ((pending?.status ?? pending?.state) as string) ?? "",
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      },
    };
    return self;
  };
  return { admin: { from: (t: string) => builder(t) }, writes };
}

// Exactly the shape create-place.ts hands over: fetchGoogleBasics output
// (which deliberately has NO `name`) plus the category seed.
function googleBasicsPayload(): Record<string, unknown> {
  return {
    google_place_id: "ChIJdemo000000000000000",
    google_name: "Cuerno Calzada",
    google_maps_url: "https://maps.google.com/?cid=123",
    lat: 25.6521,
    lng: -100.3617,
    address: "Calz. del Valle 333, Del Valle, 66220 San Pedro Garza García",
    category: "undefined",
    category_label: null,
  };
}

Deno.test("savePlaceData accepts a fetchGoogleBasics payload (no `name` key)", async () => {
  const { admin, writes } = stubClient();
  const payload = googleBasicsPayload();
  assert(!("name" in payload), "fixture must mirror GoogleBasics: no `name`");

  const res = await savePlaceData(admin, payload, "generating");

  assert(
    res.ok,
    `create rejected a real GoogleBasics payload: ${JSON.stringify(
      res.ok ? null : res.body,
    )}`,
  );
  // Both names persist (MESITA-2828): Google's own label, and the Mesita
  // name seeded from it for the name door and the operator to refine.
  assertEquals(writes.place_google.google_name, "Cuerno Calzada");
  assertEquals(
    writes.places.name,
    "Cuerno Calzada",
    "create seeds the Mesita name from Google's label",
  );
  // Slug and returned label derive from the Google observation, not "".
  assertEquals(writes.places.slug, "cuerno-calzada");
  assertEquals(res.saved.name, "Cuerno Calzada");
  assertEquals(res.saved.state, "active");
});

Deno.test("savePlaceData rejects a payload with no Google label at all", async () => {
  const { admin } = stubClient();
  const { google_name: _drop, ...rest } = googleBasicsPayload();
  const res = await savePlaceData(admin, rest, "generating");

  assert(!res.ok, "a place with no Google label must not be persisted");
  assertEquals(res.status, 400);
  assertEquals(res.body.error, "place.google_name is required");
});

Deno.test("savePlaceData strips envelope extras instead of 400ing the insert", async () => {
  const { admin, writes } = stubClient();
  const payload = {
    ...googleBasicsPayload(),
    google_types: ["mexican_restaurant", "restaurant"],
    google_source_types: ["mexican_restaurant", "restaurant"],
    editorial_summary: "Google blurb that is not a place_profiles column",
    reviews_state: { google: { status: "ready" } },
    generative_summary: undefined,
  };

  const res = await savePlaceData(admin, payload, "generating");

  assert(
    res.ok,
    `create rejected a payload with envelope extras: ${JSON.stringify(
      res.ok ? null : res.body,
    )}`,
  );
  assertEquals(writes.place_google.google_types, [
    "mexican_restaurant",
    "restaurant",
  ]);
  assertEquals(writes.place_google.google_source_types, [
    "mexican_restaurant",
    "restaurant",
  ]);
  assert(
    !("editorial_summary" in writes.places),
    "unknown Google envelope fields must not reach writePlace",
  );
  assert(
    !("reviews_state" in writes.places),
    "retired reviews_state must not reach writePlace",
  );
  assert(
    !("generative_summary" in writes.places),
    "undefined extras must not reach writePlace",
  );
});
