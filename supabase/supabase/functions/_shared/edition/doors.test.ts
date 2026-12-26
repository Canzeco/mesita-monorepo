// MESITA-6908: the text and guest-photo doors. A flagged edit writes nothing;
// a flagged guest photo also leaves the public bucket.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { applyPlaceUpdate } from "../places/place-update-apply.ts";
import { updateProfile } from "../consumers/profile-update.ts";
import type { UserRequest } from "../core/request.ts";
import { DEFAULT_EDITION_CONFIG } from "./edition-config.ts";
import type { ModerationInput, ModerationResult } from "../integrations/openai/moderation.ts";

type Row = Record<string, unknown>;
const USER = "00000000-0000-4000-8000-000000000001";
const PLACE = "11111111-1111-4111-8111-111111111111";
const BASE = "https://x.supabase.co";

/** Every read answers `rows[table]` (or nothing); every write is recorded. */
function fakeAdmin(rows: Record<string, Row | null> = {}) {
  const writes: string[] = [];
  const removed: string[] = [];
  const refusals: Row[] = [];
  const uploads: string[] = [];
  const saved: Row[] = [];
  const from = (table: string) => {
    let wrote = false;
    // deno-lint-ignore no-explicit-any
    const q: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") {
          const one = rows[table] ?? null;
          return (ok: (v: unknown) => unknown) => Promise.resolve({ data: wrote ? null : one, error: null, count: 0 }).then(ok);
        }
        return (...args: unknown[]) => {
          if (["insert", "update", "upsert", "delete"].includes(prop)) {
            wrote = true;
            if (table === "edition_refusals") refusals.push(args[0] as Row);
            else writes.push(`${table}.${prop}`);
          }
          return q;
        };
      },
    });
    return q;
  };
  const admin = {
    from,
    rpc: (name: string, args?: Row) => {
      writes.push(`rpc.${name}`);
      if (name === "consumer_write") saved.push(args?.p_consumer as Row);
      return Promise.resolve({ data: 1, error: null });
    },
    storage: {
      from: () => ({
        download: () => Promise.resolve({ data: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9])]), error: null }),
        upload: (path: string) => (uploads.push(path), Promise.resolve({ error: null })),
        getPublicUrl: (path: string) => ({ data: { publicUrl: `${BASE}/storage/v1/object/public/consumer-avatars/${path}` } }),
        remove: (paths: string[]) => (removed.push(...paths), Promise.resolve({ error: null })),
      }),
    },
  } as unknown as SupabaseClient;
  return { admin, writes, removed, refusals, uploads, saved };
}

function edition(answer: ModerationResult, config = DEFAULT_EDITION_CONFIG) {
  const calls: ModerationInput[] = [];
  return { calls, deps: { config, moderateImpl: (i: ModerationInput) => (calls.push(i), Promise.resolve(answer)) } };
}

Deno.test("place save: a flagged Presentation answers the refusal and writes nothing", async () => {
  const db = fakeAdmin();
  const e = edition({ ok: true, flagged: ["sexual"] });
  const res = await applyPlaceUpdate(db.admin, { id: PLACE, description: "typed by hand" }, {
    actor: "owner",
    userId: USER,
    source: "business-place-update",
    edition: e.deps,
  });
  assertEquals(res.status, 422);
  assertEquals((await res.json()).code, "text_refused");
  assertEquals(e.calls, [{ kind: "text", text: "typed by hand" }]);
  assertEquals(db.writes, []);
  assertEquals(db.refusals.map((r) => [r.door, r.place_id, r.user_id, r.check_kind]), [["place-text", PLACE, USER, "text"]]);
});

Deno.test("place save: a check that cannot run refuses and writes nothing; a save with no typed text asks nothing", async () => {
  const db = fakeAdmin();
  const down = edition({ ok: false, reason: "http_500" });
  const res = await applyPlaceUpdate(db.admin, { id: PLACE, products: { menu: [{ name: "Dinner", url: "https://a.mx/m.pdf" }] } }, {
    actor: "owner",
    userId: USER,
    source: "business-place-update",
    edition: down.deps,
  });
  assertEquals(res.status, 503);
  assertEquals(down.calls, [{ kind: "text", text: "Dinner" }]);
  assertEquals(db.writes, []);

  const quiet = edition({ ok: true, flagged: ["sexual"] });
  await applyPlaceUpdate(fakeAdmin().admin, { id: PLACE, phone: "+528183782164" }, {
    actor: "owner",
    userId: USER,
    source: "business-place-update",
    edition: quiet.deps,
  });
  assertEquals(quiet.calls, []);
});

Deno.test("place save: the gallery holds Edition's number of photos", async () => {
  const e = edition({ ok: true, flagged: [] }, { ...DEFAULT_EDITION_CONFIG, max_gallery_photos: 2 });
  const photos = [1, 2, 3].map((n) => `${BASE}/storage/v1/object/public/place-images/business/${PLACE}/${n}.jpg`);
  const hadUrl = Deno.env.get("SUPABASE_URL");
  Deno.env.set("SUPABASE_URL", BASE);
  try {
    const db = fakeAdmin({ places: { photos: [] } });
    const res = await applyPlaceUpdate(db.admin, { id: PLACE, photos }, {
      actor: "owner",
      userId: USER,
      source: "business-place-update",
      edition: e.deps,
    });
    assertEquals(res.status, 400);
    assertEquals(await res.json(), { ok: false, code: "too_many_photos", max: 2, error: "a gallery holds at most 2 photos" });
    assertEquals(db.writes, []);
  } finally {
    if (hadUrl === undefined) Deno.env.delete("SUPABASE_URL");
    else Deno.env.set("SUPABASE_URL", hadUrl);
  }
});

const guest: Row = { id: USER, code: "1234-5678", deleted_at: null, first_name: "Ana", last_name: "Ruiz", avatar_url: null, avatar_key: "k1", birth_year: 1990, social_private: false };
const ctxFor = (admin: unknown) => ({ env: { url: BASE }, user: { id: USER }, admin }) as unknown as UserRequest;
const AVATAR = `${BASE}/storage/v1/object/public/consumer-avatars/k1/new.jpg`;

Deno.test("guest save: a flagged profile photo is refused, never saved, and deleted from the bucket", async () => {
  const db = fakeAdmin({ consumers: guest });
  const e = edition({ ok: true, flagged: ["sexual"] });
  const res = await updateProfile(ctxFor(db.admin), { avatar_url: AVATAR }, { edition: e.deps });
  assertEquals(res.status, 422);
  assertEquals((await res.json()).code, "photo_refused");
  assertEquals(e.calls.length, 1);
  assertEquals(e.calls[0].kind, "photo");
  assertEquals(db.writes, []);
  assertEquals(db.removed, ["k1/new.jpg"]);
  assertEquals(db.refusals.map((r) => [r.door, r.user_id, r.place_id]), [["guest-photo", USER, null]]);
});

Deno.test("guest save: a photo that could not be checked is refused and kept for the retry", async () => {
  const db = fakeAdmin({ consumers: guest });
  const res = await updateProfile(ctxFor(db.admin), { avatar_url: AVATAR }, { edition: edition({ ok: false, reason: "timeout" }).deps });
  assertEquals(res.status, 503);
  assertEquals([db.writes, db.removed], [[], []]);
});

Deno.test("guest save: a flagged name writes nothing; switched off, the save lands and nothing is asked", async () => {
  const db = fakeAdmin({ consumers: guest });
  const e = edition({ ok: true, flagged: ["sexual"] });
  const res = await updateProfile(ctxFor(db.admin), { first_name: "typed" }, { edition: e.deps });
  assertEquals(res.status, 422);
  assertEquals((await res.json()).code, "text_refused");
  assertEquals(db.writes, []);

  const off = fakeAdmin({ consumers: guest });
  const quiet = edition({ ok: true, flagged: ["sexual"] }, { ...DEFAULT_EDITION_CONFIG, check_photos: false, check_text: false });
  const ok = await updateProfile(ctxFor(off.admin), { first_name: "typed", avatar_url: AVATAR }, { edition: quiet.deps });
  assertEquals(quiet.calls, []);
  assertEquals(off.writes, ["rpc.consumer_write"]);
  await ok.body?.cancel();
});

Deno.test("guest save: a name is cut to Edition's length before it is checked or saved (MESITA-6925)", async () => {
  const db = fakeAdmin({ consumers: guest });
  const e = edition({ ok: true, flagged: [] }, { ...DEFAULT_EDITION_CONFIG, max_guest_name_chars: 10 });
  const res = await updateProfile(ctxFor(db.admin), { first_name: "Abcdefghij-overflow" }, { edition: e.deps });
  const sent = JSON.stringify(e.calls);
  assertEquals([sent.includes("Abcdefghij"), sent.includes("overflow")], [true, false]);
  await res.body?.cancel();
});

Deno.test("guest save: the row never holds an address the guest can upload to (MESITA-8024)", async () => {
  const pass = () => edition({ ok: true, flagged: [] }).deps;
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(new Response(new Uint8Array([1]), { headers: { "content-type": "image/webp" } }));
  try {
    // A new photo is stored again under a server-only name; the upload goes.
    const fresh = fakeAdmin({ consumers: guest });
    const res = await updateProfile(ctxFor(fresh.admin), { avatar_url: AVATAR }, { edition: pass() });
    assertEquals(res.status, 200);
    await res.body?.cancel();
    assertEquals(/^k1\/saved-\d+-[0-9a-f-]{36}\.jpg$/.test(fresh.uploads[0]), true);
    assertEquals(fresh.saved[0].avatar_url, `${BASE}/storage/v1/object/public/consumer-avatars/${fresh.uploads[0]}`);
    assertEquals(fresh.removed.includes("k1/new.jpg"), true);

    // Re-sending the saved photo does not write it: a parallel save may have
    // deleted it, and writing it back would restore a freed address.
    const same = fakeAdmin({ consumers: { ...guest, avatar_url: AVATAR } });
    const again = await updateProfile(ctxFor(same.admin), { first_name: "Eva", avatar_url: AVATAR }, { edition: pass() });
    assertEquals(again.status, 200);
    await again.body?.cancel();
    assertEquals([same.saved, same.uploads, same.removed], [[{ first_name: "Eva" }], [], []]);
    // The three sizes are saved in the background.
    while (fresh.uploads.length < 4) await new Promise((r) => setTimeout(r, 1));
  } finally {
    globalThis.fetch = realFetch;
  }
});
