// Guard tests for the place aggregate validator + write door (MESITA-1279).
//
// Run: deno test supabase/functions/_shared/places/place-doc.test.ts
//
// Three groups:
//   1. validatePlaceProfilePatch / validatePlacePatch / validateProfilePatch
//      accept/reject — belt 2, exercised against the invariants documented
//      in place-doc.ts (each traced to a live CHECK constraint or enum).
//   2. writePlace — proves the write door actually GATES: an invalid patch
//      never reaches the mock DB, and a valid patch reaches it through
//      exactly the insert/update/delete shape each caller needs.
//   3. Structural guards: PLACE_PROFILE_PATCH_KEYS / PLACE_PATCH_KEYS never
//      collide, and `name` / `google_place_id` are refused the way repo
//      law requires (place_profiles.name writers, google_place_id
//      immutable spine).

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  PLACE_PROFILE_PATCH_KEYS,
  type PlaceProfilePatch,
  PLACE_PATCH_KEYS,
  type PlacePatch,
} from "./place-row-shape.ts";
import {
  validatePlaceProfilePatch,
  validateProfilePatch,
  validatePlacePatch,
} from "./place-patch-validate.ts";
import { PLACE_COLUMN_TABLE } from "./place-column-table.ts";
import {
  writePlace,
  writePlaceEnrichmentPins,
} from "./place-doc.ts";

// ── structural guards ───────────────────────────────────────────────────────

Deno.test("PLACE_PROFILE_PATCH_KEYS and PLACE_PATCH_KEYS never collide", () => {
  const places = new Set(PLACE_PROFILE_PATCH_KEYS as readonly string[]);
  const overlap = (PLACE_PATCH_KEYS as readonly string[]).filter((k) => places.has(k));
  assertEquals(overlap, [], "a key claimed by both tables would be ambiguous for validateProfilePatch");
});

Deno.test("validatePlaceProfilePatch: accepts `name` — Create seeds it (MESITA-6669)", () => {
  assert(validatePlaceProfilePatch({ name: "Café Central" }).ok);
  assert(!validatePlaceProfilePatch({ name: 12 }).ok);
});

Deno.test("validateProfilePatch: accepts `name` too", () => {
  assert(validateProfilePatch({ name: "Café Central" }).ok);
});

Deno.test("validatePlaceProfilePatch: mesita_name is gone (MESITA-2828)", () => {
  const res = validatePlaceProfilePatch({ mesita_name: "Café Central" });
  assert(!res.ok);
  assertEquals(res.error, "unknown place field: mesita_name");
});

// #1395 added reservations_enabled to PLACE_PROFILE_PATCH_KEYS without a
// checkPlaceProfileField branch — the door rejected every patch carrying it
// ("unknown place field"), which would have aborted the contents publish and
// the create door-write after the 2026-08-29 redeploy sweep. This pins the
// repair.
Deno.test("validatePlaceProfilePatch: accepts reservations_enabled as a boolean (the #1395 regression)", () => {
  assert(validatePlaceProfilePatch({ reservations_enabled: false }).ok);
  const bad = validatePlaceProfilePatch({ reservations_enabled: 1 });
  assert(!bad.ok);
  assertEquals(bad.error, "reservations_enabled must be a boolean");
});

// MESITA-2739 / #2729 added gate_rev 2 keys to PLACE_PROFILE_PATCH_KEYS without
// checkPlaceProfileField branches — create-place's profile_insert rejected them
// ("unknown place field: google_primary_type"). Same class as #1395 above.
Deno.test("validatePlaceProfilePatch: accepts gate_rev 2 taxonomy and payment flags (MESITA-2741)", () => {
  assert(validatePlaceProfilePatch({
    google_types: ["restaurant", "food"],
    google_source_types: ["restaurant", "food"],
    family_keys: ["dinner"],
    prepay_enabled: false,
    payments_enabled: true,
  }).ok);
  assert(validatePlaceProfilePatch({ google_types: null, google_source_types: null }).ok);
  const badPrepay = validatePlaceProfilePatch({ prepay_enabled: "no" });
  assert(!badPrepay.ok);
  assertEquals(badPrepay.error, "prepay_enabled must be a boolean");
  assert(!validatePlaceProfilePatch({ google_types: "restaurant" }).ok);
});

// MESITA-2144: these columns stop being written ahead of their DROP. The door
// refuses them by name, so a writer that still sends one fails loudly here
// instead of 42703-ing once the column is gone.
Deno.test("validatePlaceProfilePatch: rejects every column MESITA-2144 retires", () => {
  for (
    const key of [
      "vibe",
      "email",
      "country",
      "details",
      "editorial_summary",
      "established_year",
      "executive_chef",
      "facebook_rating",
      "enrich_every_days",
      "enrich_mode",
      "enrich_next_at",
    ]
  ) {
    const res = validatePlaceProfilePatch({ [key]: null });
    assert(!res.ok, key);
    assertEquals(res.error, `unknown place field: ${key}`);
  }
});

// ── validatePlaceProfilePatch: accept ──────────────────────────────────────────────

Deno.test("validatePlaceProfilePatch: accepts business_state + business_state_at together", () => {
  const res = validatePlaceProfilePatch({
    business_state: "CLOSED_TEMPORARILY",
    business_state_at: "2026-08-23T00:00:00Z",
  });
  assert(res.ok);
});

Deno.test("validatePlaceProfilePatch: accepts business_state = null (Google was silent)", () => {
  assert(validatePlaceProfilePatch({ business_state: null }).ok);
});

Deno.test("validatePlaceProfilePatch: accepts star ratings at the boundaries (0 and 5) and null", () => {
  assert(validatePlaceProfilePatch({ google_stars_overall: 0 }).ok);
  assert(validatePlaceProfilePatch({ google_stars_overall: 5 }).ok);
  assert(validatePlaceProfilePatch({ google_stars_overall: null }).ok);
});

Deno.test("validatePlaceProfilePatch: accepts non-negative counts", () => {
  const res = validatePlaceProfilePatch({
    google_review_count: 0,
    instagram_followers_count: 12_500,
    facebook_followers: null,
  });
  assert(res.ok);
});

Deno.test("validatePlaceProfilePatch: accepts price_level 1..4", () => {
  assert(validatePlaceProfilePatch({ price_level: 1 }).ok);
  assert(validatePlaceProfilePatch({ price_level: 4 }).ok);
  assert(validatePlaceProfilePatch({ price_level: null }).ok);
});

Deno.test("validatePlaceProfilePatch: accepts every serving channel or null", () => {
  assert(validatePlaceProfilePatch({ reservation_channel: "phone", reservation_target: "+525512345678" }).ok);
  assert(validatePlaceProfilePatch({ reservation_channel: "whatsapp" }).ok);
  assert(validatePlaceProfilePatch({ reservation_channel: "instagram" }).ok);
  assert(validatePlaceProfilePatch({ reservation_channel: "web" }).ok);
  assert(validatePlaceProfilePatch({ reservation_channel: "none" }).ok);
  assert(validatePlaceProfilePatch({ reservation_channel: null, reservation_target: null }).ok);
});

Deno.test("validatePlaceProfilePatch: accepts string-array fields", () => {
  const res = validatePlaceProfilePatch({
    photos: ["https://cdn.example.com/a.jpg"],
    tags: ["brunch", "rooftop"],
  });
  assert(res.ok);
});

Deno.test("validatePlaceProfilePatch: family_keys is nullable until enrichment", () => {
  assert(validatePlaceProfilePatch({ family_keys: null }).ok);
  assert(validatePlaceProfilePatch({ family_keys: ["dinner", "coffee"] }).ok);
  assert(!validatePlaceProfilePatch({ family_keys: "restaurants" }).ok);
});

Deno.test("validatePlaceProfilePatch: accepts jsonb fields as object, array, or null", () => {
  assert(validatePlaceProfilePatch({ hours: { mon: [{ open: "09:00", close: "18:00" }] } }).ok);
  assert(
    validatePlaceProfilePatch({
      google_reviews: [{ author: "Ana", rating: 5, quote: "great", date: "2026-01-01" }],
    }).ok,
  );
  assert(validatePlaceProfilePatch({ products: null }).ok);
});

// MESITA-1247 reconciliation: google_reviews/popular_times are no
// longer opaque jsonb here — place-jsonb-schemas.ts (PR #1163) is folded
// into this door so EVERY caller of writePlace gets the same content
// validation the enrich-synthesis-profile.ts/enrich-google-basics.ts call
// sites already had inline, not just those two.
Deno.test("validatePlaceProfilePatch: google_reviews/popular_times accept null (clearing the column)", () => {
  assert(validatePlaceProfilePatch({ google_reviews: null }).ok);
  assert(validatePlaceProfilePatch({ popular_times: null }).ok);
});

Deno.test("validatePlaceProfilePatch: google_reviews/popular_times accept a real partial shape", () => {
  assert(validatePlaceProfilePatch({ popular_times: [{ day: "Mon", range: "12-3pm" }] }).ok);
});

Deno.test("validatePlaceProfilePatch: rejects a hallucinated key or wrong-typed field inside the jsonb blobs", () => {
  const badReview = validatePlaceProfilePatch({ google_reviews: [{ text: "great" }] });
  assert(!badReview.ok, "a review missing author/rating/quote/date must be rejected, not passed through opaque");
  const badPopular = validatePlaceProfilePatch({ popular_times: [{ day: "Mon" }] });
  assert(!badPopular.ok, "a popular_times entry missing range must be rejected");
});

// MESITA-1249: place_profiles.enrichment (the materialized progress meter) — NOT
// nullable, unlike google_reviews/popular_times above, since the
// column carries a NOT NULL default. Full accept/reject coverage lives in
// schema-catalog.test.ts next to EnrichmentMapSchema itself; these two just
// prove the door actually wires that schema in for the "enrichment" key.
Deno.test("validatePlaceProfilePatch: accepts a real place_profiles.enrichment patch", () => {
  const res = validatePlaceProfilePatch({
    enrichment: {
      functions: { details: { state: "completed", at: "2026-08-23T00:00:00Z", detail: "ok" } },
      highWater: 1,
      blockedAt: { key: "serp", index: 2, state: "missing" },
    },
  });
  assert(res.ok);
});

Deno.test("validatePlaceProfilePatch: rejects place_profiles.enrichment = null (the column is NOT NULL, unlike the other jsonb fields)", () => {
  assert(!validatePlaceProfilePatch({ enrichment: null }).ok);
});

Deno.test("validatePlaceProfilePatch: rejects an enrichment patch smuggling the deliberately-not-folded schedule keys", () => {
  const res = validatePlaceProfilePatch({
    enrichment: { functions: {}, highWater: 0, blockedAt: null, everyDays: 30 },
  });
  assert(!res.ok);
});

Deno.test("validatePlaceProfilePatch: accepts `name` alone (google_name untouched)", () => {
  assert(validatePlaceProfilePatch({ name: "El Nuevo Nombre" }).ok);
});

Deno.test("validatePlaceProfilePatch: accepts name and google_name together when one is non-empty", () => {
  assert(validatePlaceProfilePatch({ name: null, google_name: "Google's Label" }).ok);
  assert(validatePlaceProfilePatch({ name: "Override", google_name: "" }).ok);
});

// ── validatePlaceProfilePatch: reject ──────────────────────────────────────────────

Deno.test("validatePlaceProfilePatch: rejects a non-object input", () => {
  assert(!validatePlaceProfilePatch(null).ok);
  assert(!validatePlaceProfilePatch("nope").ok);
  assert(!validatePlaceProfilePatch([1, 2, 3]).ok);
});

Deno.test("validatePlaceProfilePatch: rejects an unknown field (closed key set)", () => {
  const res = validatePlaceProfilePatch({ is_admin: true });
  assert(!res.ok);
  assertEquals(res.error, "unknown place field: is_admin");
});

Deno.test("validatePlaceProfilePatch: rejects a business_state outside the closed set", () => {
  assert(!validatePlaceProfilePatch({ business_state: "TEMPORARILY_CLOSED" }).ok);
});

Deno.test("validatePlaceProfilePatch: rejects a star rating outside 0..5", () => {
  assert(!validatePlaceProfilePatch({ google_stars_overall: -0.1 }).ok);
  assert(!validatePlaceProfilePatch({ google_stars_overall: 5.1 }).ok);
});

Deno.test("validatePlaceProfilePatch: rejects a negative count", () => {
  assert(!validatePlaceProfilePatch({ google_review_count: -1 }).ok);
});

Deno.test("validatePlaceProfilePatch: rejects price_level outside 1..4", () => {
  assert(!validatePlaceProfilePatch({ price_level: 0 }).ok);
  assert(!validatePlaceProfilePatch({ price_level: 5 }).ok);
});

Deno.test("validatePlaceProfilePatch: rejects an unknown routing channel", () => {
  const res = validatePlaceProfilePatch({ reservation_channel: "email" });
  assert(!res.ok);
});

Deno.test("validatePlaceProfilePatch: rejects a string where an array is required", () => {
  assert(!validatePlaceProfilePatch({ tags: "brunch" }).ok);
  assert(!validatePlaceProfilePatch({ photos: null }).ok, "photos is NOT NULL — no null patch value");
});

Deno.test("validatePlaceProfilePatch: rejects a scalar where jsonb is required", () => {
  assert(!validatePlaceProfilePatch({ hours: "always open" }).ok);
});

Deno.test("validatePlaceProfilePatch: rejects name and google_name both empty in the same patch (place_profiles_name_present)", () => {
  const res = validatePlaceProfilePatch({ name: null, google_name: "" });
  assert(!res.ok);
  assertEquals(
    res.error,
    "name and google_name cannot both be empty in the same patch " +
      "(place_profiles_name_present — the place would have no name)",
  );
});

Deno.test("validatePlaceProfilePatch: rejects google_place_id of the wrong type", () => {
  assert(!validatePlaceProfilePatch({ google_place_id: 12345 }).ok);
});

// ── validatePlacePatch: accept ────────────────────────────────────────────

Deno.test("validatePlacePatch: accepts a state transition within the closed enum", () => {
  assert(validatePlacePatch({ state: "active" }).ok);
  assert(validatePlacePatch({ state: "paused" }).ok);
  assert(validatePlacePatch({ state: "archived" }).ok);
});

Deno.test("validatePlacePatch: accepts slug + currency together", () => {
  assert(validatePlacePatch({ slug: "cafe-central", currency: "MXN" }).ok);
});

Deno.test("validatePlacePatch: accepts the content_state ladder", () => {
  for (const s of ["generating", "ready", "failed"]) {
    assert(validatePlacePatch({ content_state: s }).ok, s);
  }
});

// MESITA-2144: the enums still carry these labels until the profiles-view
// migration drops them, but no writer sends one — so the door refuses them,
// and a straggler fails here rather than 22P02-ing after the drop.
Deno.test("validatePlacePatch: rejects the dead place_state and content_state labels", () => {
  for (const s of ["lead", "pending_review", "pending_verification"]) {
    assert(!validatePlacePatch({ state: s }).ok, s);
  }
  assert(!validatePlacePatch({ content_state: "queued" }).ok);
});

// ── validatePlacePatch: reject ────────────────────────────────────────────

Deno.test("validatePlacePatch: rejects an unknown field (closed key set)", () => {
  const res = validatePlacePatch({ owner_id: "some-uuid" });
  assert(!res.ok);
  assertEquals(res.error, "unknown place-row field: owner_id");
});

Deno.test("validatePlacePatch: rejects a state outside the closed enum", () => {
  assert(!validatePlacePatch({ state: "deleted" }).ok);
});

Deno.test("validatePlacePatch: rejects a content_state outside the ladder", () => {
  assert(!validatePlacePatch({ content_state: "done" }).ok);
});

Deno.test("validatePlacePatch: rejects null or empty on a NOT NULL string/enum", () => {
  assert(!validatePlacePatch({ slug: "" }).ok);
  assert(!validatePlacePatch({ currency: null }).ok);
  assert(!validatePlacePatch({ state: null }).ok);
});

// ── validateProfilePatch ────────────────────────────────────────────────────

Deno.test("validateProfilePatch: accepts a patch mixing place_profiles and places fields, like the view's real callers send", () => {
  const res = validateProfilePatch({
    name: "El Nuevo Nombre",
    category: "cafe",
    state: "active",
    currency: "MXN",
  });
  assert(res.ok);
});

Deno.test("validateProfilePatch: still enforces each field's own rule regardless of which table it belongs to", () => {
  assert(!validateProfilePatch({ state: "deleted" }).ok, "bad places field");
  assert(!validateProfilePatch({ price_level: 9 }).ok, "bad place_profiles field");
});

// ── writePlace: the write door itself ───────────────────────────────────────

/** Throws if the mock's .from() is ever called — proves validation gates
 * before any DB call happens. */
function unreachableAdmin(): SupabaseClient {
  return {
    from() {
      throw new Error("writePlace must not reach the DB on an invalid patch");
    },
  } as unknown as SupabaseClient;
}

Deno.test("writePlace: an invalid profile field never reaches the DB", async () => {
  const admin = unreachableAdmin();
  // Simulates the same Belt 1 bypass consumer-doc.test.ts documents: a real
  // caller decodes HTTP JSON as `unknown` and casts before calling the door.
  const invalidPatch = { price_level: 9 } as unknown as PlaceProfilePatch;
  const res = await writePlace(admin, {
    mode: "update",
    id: "11111111-1111-1111-1111-111111111111",
    patch: invalidPatch,
  });
  assert(!res.ok);
  assertEquals(res.error, "price_level must be between 1 and 4, or null");
});

Deno.test("writePlace: an invalid place-row field never reaches the DB", async () => {
  const admin = unreachableAdmin();
  const invalidPatch = { content_state: "done" } as unknown as PlacePatch;
  const res = await writePlace(admin, { mode: "update", id: "place-1", patch: invalidPatch });
  assert(!res.ok);
  assertEquals(res.error, "content_state must be one of generating, ready, failed");
});

Deno.test("writePlace: refuses to update google_place_id, before validation even runs", async () => {
  const admin = unreachableAdmin();
  const res = await writePlace(admin, {
    mode: "update",
    id: "place-1",
    patch: { google_place_id: "ChIJ-new-value" },
  });
  assert(!res.ok);
  assertEquals(res.error, "google_place_id is immutable once set — only the create path may write it");
});

type Call = { table: string; op: "insert" | "update" | "delete" | "select" | "rpc"; value?: Record<string, unknown>; eq: [string, unknown][] };

/** A Supabase mock recording every call; `rows` answers reads per table. */
function fakePlaceAdmin(opts: { rows?: Record<string, Record<string, unknown> | null>; errorCode?: string; errorOn?: string; rpcAnswer?: unknown } = {}) {
  const calls: Call[] = [];
  const admin = {
    from: (table: string) => {
      const chain = (call: Call) => {
        calls.push(call);
        const error = opts.errorCode && (!opts.errorOn || opts.errorOn === table) ? { message: "conflict", code: opts.errorCode } : null;
        const data = opts.rows && table in opts.rows ? opts.rows[table] : null;
        const result = { data, error };
        const c: Record<string, unknown> = {
          eq: (col: string, v: unknown) => (call.eq.push([col, v]), c),
          neq: (col: string, v: unknown) => (call.eq.push([`!${col}`, v]), c),
          select: () => c,
          single: () => Promise.resolve(result),
          maybeSingle: () => Promise.resolve(result),
          then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => Promise.resolve(result).then(resolve, reject),
        };
        return c;
      };
      return {
        insert: (value: Record<string, unknown>) => chain({ table, op: "insert", value, eq: [] }),
        update: (value: Record<string, unknown>) => chain({ table, op: "update", value, eq: [] }),
        delete: () => chain({ table, op: "delete", eq: [] }),
        select: () => chain({ table, op: "select", eq: [] }),
      };
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ table: fn, op: "rpc", value: args, eq: [] });
      return Promise.resolve({ data: opts.rpcAnswer ?? { ok: true }, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

Deno.test("PLACE_COLUMN_TABLE names a table for every writable column", () => {
  for (const key of [...PLACE_PROFILE_PATCH_KEYS, ...PLACE_PATCH_KEYS]) {
    assert(PLACE_COLUMN_TABLE[key], key);
  }
});

Deno.test("writePlace: an update reaches each table with only its own columns", async () => {
  const { admin, calls } = fakePlaceAdmin();
  const res = await writePlace(admin, {
    mode: "update",
    id: "place-1",
    patch: { name: "Nuevo", instagram_followers_count: 3000, google_name: "G", reservations_enabled: false, state: "active" },
  });
  assert(res.ok);
  assertEquals(res.row, null);
  // One SQL call, so the four tables commit or roll back together.
  assertEquals(calls.map((c) => [c.table, c.op, c.value]), [
    ["place_write", "rpc", {
      p_id: "place-1",
      p_parts: {
        places: { name: "Nuevo", status: "active" },
        place_enrichment: { instagram_followers_count: 3000 },
        place_settings: { reservations_enabled: false },
        place_google: { google_name: "G" },
      },
    }],
  ]);
});

// Data loss (MESITA-6260): the Enrich commit's version check rides the one
// write call, so a person's save that landed mid-commit is never overwritten.
Deno.test("writePlace: a stamp-guarded update sends the stamp in the one write call", async () => {
  const { admin, calls } = fakePlaceAdmin();
  const res = await writePlace(admin, {
    mode: "update",
    id: "place-1",
    patch: { content_state: "ready", name: "Nuevo" },
    onlyIfUpdatedAt: "2026-12-06T10:00:00.123456+00:00",
  });
  assert(res.ok);
  assertEquals(calls.map((c) => [c.table, c.op, c.value]), [
    ["place_write", "rpc", {
      p_id: "place-1",
      p_parts: { places: { content_status: "ready", name: "Nuevo" } },
      p_expect_updated_at: "2026-12-06T10:00:00.123456+00:00",
    }],
  ]);
});

Deno.test("writePlace: a stamp that no longer matches answers stale", async () => {
  const { admin } = fakePlaceAdmin({ rpcAnswer: { ok: false, code: "stale" } });
  const res = await writePlace(admin, {
    mode: "update",
    id: "place-1",
    patch: { content_state: "ready", name: "Nuevo" },
    onlyIfUpdatedAt: "2026-12-06T10:00:00.123456+00:00",
  });
  assert(!res.ok);
  assertEquals(res.code, "stale");
});

Deno.test("writePlace: a multi-table update of a place that does not exist says no row", async () => {
  const { admin } = fakePlaceAdmin({ rpcAnswer: { ok: false, code: "no_row" } });
  const res = await writePlace(admin, {
    mode: "update",
    id: "gone",
    patch: { name: "Nuevo", google_name: "G" },
  });
  assert(!res.ok);
  assertEquals(res.error, "no row");
});

Deno.test("writePlace: an insert writes places first, then the 1:1 rows by place_id", async () => {
  const { admin, calls } = fakePlaceAdmin({ rows: { places: { id: "place-1", slug: "cafe-central", state: "active" } } });
  const res = await writePlace(admin, {
    mode: "insert",
    patch: {
      google_place_id: "ChIJ123",
      google_name: "Café Central",
      name: "Café Central",
      slug: "cafe-central",
      state: "active",
      content_state: "ready",
      payments_enabled: false,
    },
    select: "id, slug, state",
    creationPaymentId: "pay-1",
  });
  assert(res.ok, res.ok ? undefined : res.error);
  assertEquals(res.row, { id: "place-1", slug: "cafe-central", state: "active" });
  assertEquals(calls.map((c) => [c.table, c.op, c.value]), [
    ["places", "insert", { name: "Café Central", slug: "cafe-central", status: "active", content_status: "ready", creation_payment_id: "pay-1" }],
    ["place_settings", "update", { payments_enabled: false }],
    ["place_google", "update", { google_place_id: "ChIJ123", google_name: "Café Central" }],
  ]);
});

Deno.test("writePlace: an insert's category waits for Google, and applies only while still undefined", async () => {
  const { admin, calls } = fakePlaceAdmin({ rows: { places: { id: "place-1" } } });
  const res = await writePlace(admin, {
    mode: "insert",
    patch: { name: "X", slug: "x", category: "cafe", google_source_types: ["cafe"] },
  });
  assert(res.ok, res.ok ? undefined : res.error);
  assertEquals(calls.map((c) => [c.table, c.op, c.value, c.eq]), [
    ["places", "insert", { name: "X", slug: "x" }, []],
    ["place_google", "update", { google_source_types: ["cafe"] }, [["place_id", "place-1"]]],
    ["places", "update", { category: "cafe" }, [["id", "place-1"], ["category", "undefined"]]],
  ]);
});

Deno.test("writePlace: a failed 1:1 write after the insert deletes the place and surfaces the code", async () => {
  const { admin, calls } = fakePlaceAdmin({ rows: { places: { id: "place-1" } }, errorCode: "23505", errorOn: "place_google" });
  const res = await writePlace(admin, {
    mode: "insert",
    patch: { google_place_id: "ChIJ123", name: "X", slug: "x" },
    select: "id",
  });
  assert(!res.ok);
  assertEquals(res.code, "23505");
  assertEquals(calls.at(-1)?.table, "places");
  assertEquals(calls.at(-1)?.op, "delete");
});

Deno.test("writePlace: a blank name in a patch with a new Google label takes the label", async () => {
  const { admin, calls } = fakePlaceAdmin();
  await writePlace(admin, { mode: "update", id: "place-1", patch: { name: "  ", google_name: " Nuevo " } });
  assertEquals((calls[0].value as { p_parts: Record<string, unknown> }).p_parts.places, { name: "Nuevo" });
});

Deno.test("writePlace: delete removes the places row (the 1:1 rows cascade)", async () => {
  const { admin, calls } = fakePlaceAdmin();
  const res = await writePlace(admin, { mode: "delete", id: "place-1" });
  assert(res.ok);
  assertEquals(calls.map((c) => [c.table, c.op, c.eq]), [["places", "delete", [["id", "place-1"]]]]);
});

Deno.test("writePlace: a places update can match only while the row is still generating", async () => {
  const { admin, calls } = fakePlaceAdmin({ rows: { places: { content_state: "failed" } } });
  const res = await writePlace(admin, {
    mode: "update",
    id: "place-1",
    patch: { content_state: "failed" },
    onlyWhile: "generating",
    select: "content_state",
    selectMode: "maybeSingle",
  });
  assert(res.ok);
  assertEquals(res.row, { content_state: "failed" });
  assertEquals(calls[0].eq, [["id", "place-1"], ["content_status", "generating"]]);
});

Deno.test("writePlace: a guarded update that matches no row writes nothing else", async () => {
  const { admin, calls } = fakePlaceAdmin({ rows: { places: null } });
  const res = await writePlace(admin, {
    mode: "update",
    id: "place-1",
    patch: { content_state: "generating" },
    unlessWhile: "generating",
    select: "id",
    selectMode: "maybeSingle",
  });
  assert(res.ok);
  assertEquals(res.row, null);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].eq, [["id", "place-1"], ["!content_status", "generating"]]);
});

Deno.test("writePlaceEnrichmentPins merges the pins in one SQL call", async () => {
  const { admin, calls } = fakePlaceAdmin();
  const res = await writePlaceEnrichmentPins(admin, "place-1", { name: { source: "business" } });
  assertEquals(res.error, null);
  assertEquals(calls.map((c) => [c.table, c.op, c.value]), [
    ["place_enrichment_pins_merge", "rpc", { p_place: "place-1", p_pins: { name: { source: "business" } } }],
  ]);
});

// MESITA-2785: Google's Table B markers never reach google_types.
Deno.test("the door drops Google's Table B types from google_types", () => {
  const r = validatePlaceProfilePatch({
    google_types: ["night_club", "bar", "point_of_interest", "establishment"],
  });
  assertEquals(r.ok && r.patch.google_types, ["night_club", "bar"]);
});
