// MESITA-6908: the Edition checks. What an unwanted write would be: a flagged
// edit let through, an edit let through because the check could not run, or
// a call made while the check is switched off.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { checkPhoto, checkText, refusalResponse } from "./check.ts";
import { DEFAULT_EDITION_CONFIG, editionConfigFrom, validateEditionChanges } from "./edition-config.ts";
import { moderate, type ModerationInput, type ModerationResult } from "../integrations/openai/moderation.ts";

type Row = Record<string, unknown>;

function fakeAdmin(stored: unknown = {}) {
  const refusals: Row[] = [];
  const admin = {
    from(table: string) {
      if (table === "app_config") {
        return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { edition_config: stored }, error: null }) }) }) };
      }
      if (table === "edition_refusals") {
        return { insert: (row: Row) => (refusals.push(row), Promise.resolve({ error: null })) };
      }
      throw new Error(`unexpected table ${table}`);
    },
  } as unknown as SupabaseClient;
  return { admin, refusals };
}

function moderator(answer: ModerationResult) {
  const calls: ModerationInput[] = [];
  return { calls, moderateImpl: (input: ModerationInput) => (calls.push(input), Promise.resolve(answer)) };
}

const PHOTO = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), mime: "image/jpeg" };
const CTX = { door: "place-photo" as const, userId: "u1", placeId: "p1" };

Deno.test("a flagged photo is refused and leaves one trail row, never the photo", async () => {
  const { admin, refusals } = fakeAdmin();
  const m = moderator({ ok: true, flagged: ["sexual", "harassment"] });
  const verdict = await checkPhoto(admin, CTX, PHOTO, m);
  assertEquals(verdict, { outcome: "refused", categories: ["sexual"] });
  assertEquals(refusals, [{ user_id: "u1", place_id: "p1", door: "place-photo", check_kind: "photo", outcome: "refused", categories: ["sexual"] }]);
  const res = refusalResponse("photo", verdict)!;
  assertEquals(res.status, 422);
  assertEquals(await res.json(), { ok: false, code: "photo_refused", error: "This photo can't be used. Try another one." });
});

Deno.test("a category that is switched off does not refuse", async () => {
  const { admin, refusals } = fakeAdmin();
  const m = moderator({ ok: true, flagged: ["violence", "harassment"] });
  assertEquals(await checkPhoto(admin, CTX, PHOTO, m), { outcome: "pass" });
  assertEquals(refusals, []);
  assertEquals(refusalResponse("photo", { outcome: "pass" }), null);
});

Deno.test("a check that cannot run refuses with Try again, never lets through", async () => {
  for (const answer of [{ ok: false as const, reason: "timeout" }, { ok: false as const, reason: "no_key" }]) {
    const { admin, refusals } = fakeAdmin();
    const verdict = await checkPhoto(admin, CTX, PHOTO, moderator(answer));
    assertEquals(verdict, { outcome: "unavailable", reason: answer.reason });
    assertEquals(refusals.length, 1);
    assertEquals(refusals[0].outcome, "unavailable");
    const res = refusalResponse("photo", verdict)!;
    assertEquals(res.status, 503);
    assertEquals((await res.json()).error, "Couldn't check this photo. Try again.");
  }
  // A moderator that throws is the same refusal.
  const { admin } = fakeAdmin();
  const thrown = await checkPhoto(admin, CTX, PHOTO, { moderateImpl: () => Promise.reject(new Error("boom")) });
  assertEquals(thrown.outcome, "unavailable");
});

Deno.test("switched off, the edit passes and no call is made", async () => {
  const photosOff = fakeAdmin({ check_photos: false });
  const m1 = moderator({ ok: true, flagged: ["sexual"] });
  assertEquals(await checkPhoto(photosOff.admin, CTX, PHOTO, m1), { outcome: "pass" });
  assertEquals(m1.calls.length, 0);
  // The photo switch does not switch the text check off, and the other way round.
  assertEquals((await checkText(photosOff.admin, { ...CTX, door: "place-text" }, ["hello"], m1)).outcome, "refused");

  const textOff = fakeAdmin({ check_text: false });
  const m2 = moderator({ ok: true, flagged: ["sexual"] });
  assertEquals(await checkText(textOff.admin, { ...CTX, door: "place-text" }, ["hello"], m2), { outcome: "pass" });
  assertEquals(m2.calls.length, 0);

  // Nothing refused is nothing to ask.
  const none = fakeAdmin({ refused_categories: [] });
  const m3 = moderator({ ok: true, flagged: ["sexual"] });
  assertEquals(await checkPhoto(none.admin, CTX, PHOTO, m3), { outcome: "pass" });
  assertEquals(m3.calls.length, 0);
});

Deno.test("empty text makes no call; typed text goes in one call", async () => {
  const { admin } = fakeAdmin();
  const m = moderator({ ok: true, flagged: [] });
  assertEquals(await checkText(admin, { ...CTX, door: "guest-text" }, [null, "  ", undefined], m), { outcome: "pass" });
  assertEquals(m.calls.length, 0);
  await checkText(admin, { ...CTX, door: "guest-text" }, [" Ana ", null, "López"], m);
  assertEquals(m.calls, [{ kind: "text", text: "Ana\nLópez" }]);
});

Deno.test("settings that cannot be read are the defaults: the checks stay on", async () => {
  const admin = {
    from: (table: string) =>
      table === "app_config"
        ? { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: "down" } }) }) }) }
        : { insert: () => Promise.resolve({ error: null }) },
  } as unknown as SupabaseClient;
  const m = moderator({ ok: true, flagged: ["sexual/minors"] });
  assertEquals((await checkPhoto(admin, CTX, PHOTO, m)).outcome, "refused");
});

Deno.test("the settings: defaults, clamps and a save that refuses a bad value", () => {
  assertEquals(editionConfigFrom(null), DEFAULT_EDITION_CONFIG);
  assertEquals(DEFAULT_EDITION_CONFIG.refused_categories, ["sexual", "sexual/minors", "violence/graphic", "self-harm"]);
  assertEquals(editionConfigFrom({ max_photo_mb: 99, max_gallery_photos: 0, refused_categories: ["hate", "nope"] }), {
    ...DEFAULT_EDITION_CONFIG,
    max_photo_mb: 8,
    max_gallery_photos: 1,
    refused_categories: ["hate"],
  });
  assertEquals(validateEditionChanges({ max_photo_mb: 9 }), { ok: false, error: "max_photo_mb must be an integer 1-8" });
  assertEquals(validateEditionChanges({ check_photos: "no" }), { ok: false, error: "check_photos must be true or false" });
  assertEquals(validateEditionChanges({ refused_categories: ["nudity"] }).ok, false);
  assertEquals(validateEditionChanges({ check_text: false, refused_categories: ["hate", "sexual"] }), {
    ok: true,
    changes: { check_text: false, refused_categories: ["sexual", "hate"] },
  });
});

Deno.test("moderate: sends the photo as a data URL to omni-moderation and reads the flagged categories", async () => {
  let sent: { url: string; body: Record<string, unknown>; auth: string | null } | null = null;
  const fetchImpl = ((url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") };
    return Promise.resolve(Response.json({ results: [{ flagged: true, categories: { sexual: true, violence: false, made_up: true } }] }));
  }) as unknown as typeof fetch;
  const res = await moderate({ kind: "photo", ...PHOTO }, { apiKey: "k", fetchImpl });
  assertEquals(res, { ok: true, flagged: ["sexual"] });
  assertEquals(sent!.url, "https://api.openai.com/v1/moderations");
  assertEquals(sent!.auth, "Bearer k");
  assertEquals(sent!.body, {
    model: "omni-moderation-latest",
    input: [{ type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/4A==" } }],
  });
});

Deno.test("moderate: no key, a non-200 and a strange answer are all failures, never a pass", async () => {
  const answer = (r: Response) => (() => Promise.resolve(r)) as unknown as typeof fetch;
  assertEquals(await moderate({ kind: "text", text: "x" }, { apiKey: "" , fetchImpl: answer(Response.json({})) }), { ok: false, reason: "no_key" });
  assertEquals(await moderate({ kind: "text", text: "x" }, { apiKey: "k", fetchImpl: answer(new Response("no", { status: 500 })) }), { ok: false, reason: "http_500" });
  assertEquals(await moderate({ kind: "text", text: "x" }, { apiKey: "k", fetchImpl: answer(Response.json({ results: [] })) }), { ok: false, reason: "bad_shape" });
  const throws = (() => Promise.reject(new Error("net"))) as unknown as typeof fetch;
  assertEquals(await moderate({ kind: "text", text: "x" }, { apiKey: "k", fetchImpl: throws }), { ok: false, reason: "network" });
});
