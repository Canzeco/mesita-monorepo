// MESITA-6908: the place photo door. A flagged photo, or one the check could
// not read, is never written to Storage; switched off, the photo is stored
// and OpenAI is never asked.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { storeBusinessPhoto } from "./business-photo-store.ts";
import { DEFAULT_EDITION_CONFIG } from "../edition/edition-config.ts";
import type { ModerationResult } from "../integrations/openai/moderation.ts";

const PLACE = "11111111-1111-1111-1111-111111111111";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(32).fill(7)]);

function harness(answer: ModerationResult, config = DEFAULT_EDITION_CONFIG) {
  const uploads: string[] = [];
  const refusals: Record<string, unknown>[] = [];
  let asked = 0;
  const admin = {
    storage: {
      from: () => ({
        upload: (path: string) => (uploads.push(path), Promise.resolve({ error: null })),
        list: () => Promise.resolve({ data: [], error: null }),
        download: () => Promise.resolve({ data: null, error: { message: "none" } }),
      }),
    },
    from: (table: string) => {
      if (table !== "edition_refusals") throw new Error(`unexpected table ${table}`);
      return { insert: (row: Record<string, unknown>) => (refusals.push(row), Promise.resolve({ error: null })) };
    },
  } as unknown as SupabaseClient;
  const run = (bytes: Uint8Array = JPEG) =>
    storeBusinessPhoto(
      { admin, supabaseUrl: "https://x.supabase.co", userId: "u1" },
      PLACE,
      new File([bytes as BlobPart], "a.jpg"),
      { config, moderateImpl: () => (asked++, Promise.resolve(answer)), after: (t) => void t.catch(() => {}) },
    );
  return { run, uploads, refusals, asked: () => asked };
}

Deno.test("a flagged photo answers the refusal and stores nothing", async () => {
  const h = harness({ ok: true, flagged: ["sexual"] });
  const res = await h.run();
  assertEquals(res.status, 422);
  assertEquals((await res.json()).code, "photo_refused");
  assertEquals(h.uploads, []);
  assertEquals(h.refusals.length, 1);
  assertEquals([h.refusals[0].door, h.refusals[0].place_id, h.refusals[0].user_id], ["place-photo", PLACE, "u1"]);
});

Deno.test("a check that could not run refuses and stores nothing", async () => {
  const h = harness({ ok: false, reason: "timeout" });
  const res = await h.run();
  assertEquals(res.status, 503);
  assertEquals((await res.json()).code, "photo_check_unavailable");
  assertEquals(h.uploads, []);
});

Deno.test("a clean photo is stored after one check", async () => {
  const h = harness({ ok: true, flagged: [] });
  const res = await h.run();
  assertEquals(res.status, 200);
  assertEquals(h.asked(), 1);
  assertEquals(h.uploads.length, 1);
  assertEquals(h.refusals, []);
});

Deno.test("switched off, the photo is stored and OpenAI is never asked", async () => {
  const h = harness({ ok: true, flagged: ["sexual"] }, { ...DEFAULT_EDITION_CONFIG, check_photos: false });
  const res = await h.run();
  assertEquals(res.status, 200);
  assertEquals(h.asked(), 0);
  assertEquals(h.uploads.length, 1);
});

Deno.test("the largest photo is Edition's number, and a file that is not a photo is never checked", async () => {
  const small = harness({ ok: true, flagged: [] }, { ...DEFAULT_EDITION_CONFIG, max_photo_mb: 1 });
  const big = new Uint8Array(1024 * 1024 + 1);
  big.set(JPEG);
  const res = await small.run(big);
  assertEquals(res.status, 400);
  assertEquals(await res.json(), { ok: false, code: "photo_too_large", max_mb: 1, error: "A photo can be up to 1 MB" });
  const notPhoto = await small.run(new TextEncoder().encode("%PDF-1.7 not a photo at all"));
  assertEquals((await notPhoto.json()).code, "not_a_photo");
  assertEquals([small.asked(), small.uploads.length], [0, 0]);
});
