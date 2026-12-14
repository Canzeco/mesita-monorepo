// buildPlaceUpdate is the whitelist between an operator's save and the
// profile row (MESITA-2982). What it guards is data loss: a key the body
// never sent must not be written, a blank must clear rather than store "",
// and a refused field must stop the whole save instead of half-writing it.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { buildPlaceUpdate, type UpdateBody } from "./place-update.ts";

const FAMILIES = [
  { slug: "coffee", label: "Coffee", emoji: "☕", sort_order: 1 },
  { slug: "tacos", label: "Tacos", emoji: "🌮", sort_order: 7 },
];

async function refused(body: UpdateBody, families = FAMILIES) {
  const r = buildPlaceUpdate(body, families);
  assert(!r.ok, "expected a refusal");
  return { status: r.response.status, body: await r.response.json() };
}

Deno.test("only the keys the body sent reach the patch", () => {
  const r = buildPlaceUpdate({ id: "p1", description: "  A café.  " }, FAMILIES);
  assert(r.ok);
  assertEquals(r.update, { description: "A café." });
  assertEquals(r.familyKeys, undefined);
  assertEquals(r.resetFields, []);
});

Deno.test("a blank link or Presentation clears the field; a sent name is dropped (MESITA-6669)", () => {
  const r = buildPlaceUpdate(
    { id: "p1", name: "Not Google's", website_url: " ", instagram_url: null, description: null },
    FAMILIES,
  );
  assert(r.ok);
  assertEquals(r.update, {
    website_url: null,
    instagram_url: null,
    description: null,
  });
});

Deno.test("tags are trimmed and deduplicated; families are validated against the vocabulary", () => {
  const r = buildPlaceUpdate(
    { id: "p1", tags: [" patio", "patio", ""], family_keys: ["tacos", "coffee"] },
    FAMILIES,
  );
  assert(r.ok);
  assertEquals(r.update, { tags: ["patio"] });
  assertEquals(r.familyKeys, ["coffee", "tacos"]);
});

Deno.test("a Reset may ride alone, with no edit", () => {
  // An older build's Reset of the retired name field is dropped (MESITA-6669).
  const r = buildPlaceUpdate({ id: "p1", reset_fields: ["name", "tags"] }, FAMILIES);
  assert(r.ok);
  assertEquals(r.update, {});
  assertEquals(r.resetFields, ["tags"]);
});

Deno.test("a body with nothing editable is a 400", async () => {
  assertEquals(await refused({ id: "p1" }), {
    status: 400,
    body: { ok: false, error: "No editable fields provided" },
  });
});

Deno.test("one bad field refuses the whole save", async () => {
  assertEquals(
    (await refused({ id: "p1", description: "ok", website_url: "http://x.com" })).body.error,
    "website_url must be a valid https:// URL",
  );
  assertEquals(
    (await refused({ id: "p1", phone: "81 8378 2164" })).body.code,
    "phone_needs_country_code",
  );
  assertEquals(
    (await refused({ id: "p1", reservations_enabled: "yes" } as unknown as UpdateBody)).status,
    400,
  );
  assertEquals((await refused({ id: "p1", reset_fields: ["hours"] })).status, 400);
  assertEquals(
    (await refused({ id: "p1", prepay_enabled: "yes" } as unknown as UpdateBody)).status,
    400,
  );
});

Deno.test("Prepayments flips on its own (MESITA-3098)", () => {
  const r = buildPlaceUpdate({ id: "p1", prepay_enabled: true }, FAMILIES);
  assert(r.ok);
  assertEquals(r.update, { prepay_enabled: true });
});

Deno.test("the Reservations phone is stored as E.164; blank hands it back to Google's (MESITA-3601)", async () => {
  const set = buildPlaceUpdate({ id: "p1", reservation_target: "+52 (81) 8378-2164" }, FAMILIES);
  assert(set.ok);
  assertEquals(set.update, { reservation_target: "+528183782164" });
  const bare = buildPlaceUpdate({ id: "p1", reservation_target: "81 8378 2164" }, FAMILIES);
  assert(bare.ok);
  assertEquals(bare.update, { reservation_target: "+528183782164" });
  const cleared = buildPlaceUpdate({ id: "p1", reservation_target: "  " }, FAMILIES);
  assert(cleared.ok);
  assertEquals(cleared.update, { reservation_target: null });
  for (const bad of ["8378 2164", "+1 555", "call me", 5218183782164]) {
    assertEquals(
      (await refused({ id: "p1", reservation_target: bad } as unknown as UpdateBody)).body.code,
      "reservation_phone_invalid",
    );
  }
});

Deno.test("families with no vocabulary loaded is a 500, never a clear", async () => {
  assertEquals(await refused({ id: "p1", family_keys: ["tacos"] }, []), {
    status: 500,
    body: { ok: false, error: "Family vocabulary unavailable" },
  });
});

Deno.test("Edition's lowered caps refuse the whole save (MESITA-6925)", async () => {
  const limits = { descriptionMax: 100, tagsMax: 2, familiesMax: 1 };
  const one = (body: UpdateBody) => {
    const r = buildPlaceUpdate(body, FAMILIES, limits);
    assert(!r.ok, "expected a refusal");
    return r.response.json();
  };
  assertEquals((await one({ id: "p1", description: "x".repeat(101) })).code, "description_too_long");
  assertEquals((await one({ id: "p1", tags: ["a", "b", "c"] })).code, "too_many_tags");
  assertEquals((await one({ id: "p1", family_keys: ["coffee", "tacos"] })).code, "too_many_families");
  const at = buildPlaceUpdate({ id: "p1", description: "x".repeat(100), tags: ["a", "b"], family_keys: ["tacos"] }, FAMILIES, limits);
  assert(at.ok, "a save at the caps goes through");
});

Deno.test("a cap above the code's own never widens it (MESITA-6925)", async () => {
  const r = buildPlaceUpdate({ id: "p1", tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, FAMILIES, { tagsMax: 50 });
  assert(!r.ok);
  assertEquals((await r.response.json()).max, 20);
});
