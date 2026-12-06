// The whole DM path with fakes (MESITA-5233): claim → consumer → fields →
// prove → reply → background copy. no_claim: Meta's real responses and the
// hosted runtime keeping the background task alive (mocked here; check
// function_logs for ig_photo_copied once INSTAGRAM_PHOTO_COPY is on).

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { handleDm } from "./instagram-dm-proof.ts";

const BASE = "https://x.supabase.co";
const UID = "00000000-0000-4000-8000-0000000a5233";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
const TOKEN = "secret-token-123";

type World = {
  consumer: { use_instagram_photo: boolean; avatar_url: string | null; birth_year: number | null };
  outcome: string;
  claim: Record<string, unknown> | null;
  updates: Record<string, unknown>[];
  uploads: string[];
  removed: string[][];
  graphUrls: string[];
  replies: string[];
  raceLost?: boolean;
};

function world(over: Partial<World> = {}): World {
  return {
    consumer: { use_instagram_photo: true, avatar_url: null, birth_year: 1990 },
    outcome: "verified",
    claim: { created_at: new Date().toISOString(), consumer_id: UID },
    updates: [],
    uploads: [],
    removed: [],
    graphUrls: [],
    replies: [],
    ...over,
  };
}

function fakeAdmin(w: World): SupabaseClient {
  const chain = (result: unknown) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is"]) q[k] = () => q;
    q.maybeSingle = () => Promise.resolve(result);
    return q;
  };
  return {
    from(table: string) {
      if (table === "consumer_instagram_claims") return chain({ data: w.claim, error: null });
      // MESITA-5507: the photo yes lives in consumer_instagram, read as a 1:1 embed.
      if (table === "consumer_instagram") return { select: () => chain({ data: w.consumer, error: null }) };
      return {
        select: () => chain({ data: { ...w.consumer, consumer_instagram: w.consumer }, error: null }),
        update(patch: Record<string, unknown>) {
          w.updates.push(patch);
          const q: Record<string, unknown> = {};
          for (const k of ["eq", "is"]) q[k] = () => q;
          q.select = () => Promise.resolve({ data: w.raceLost ? [] : [{ id: UID }], error: null });
          return q;
        },
      };
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      // MESITA-6169: the consumer write door is one SQL function.
      if (fn === "consumer_write") {
        w.updates.push(args.p_consumer as Record<string, unknown>);
        return Promise.resolve({ data: w.raceLost ? 0 : 1, error: null });
      }
      return Promise.resolve({ data: { ok: w.outcome === "verified", code: w.outcome }, error: null });
    },
    storage: {
      from: () => ({
        upload: (path: string) => {
          w.uploads.push(path);
          return Promise.resolve({ error: null });
        },
        remove: (paths: string[]) => {
          w.removed.push(paths);
          return Promise.resolve({ error: null });
        },
      }),
    },
  } as unknown as SupabaseClient;
}

function fakeFetch(w: World, pic = "https://scontent.cdninstagram.com/p.jpg", picBody: BodyInit = JPEG): typeof fetch {
  return (input, init) => {
    const url = String(input);
    if (url.includes("graph.instagram.com") && url.includes("/me/messages")) {
      w.replies.push(JSON.parse(String(init?.body)).message.text);
      return Promise.resolve(new Response("{}"));
    }
    if (url.includes("graph.instagram.com")) {
      w.graphUrls.push(url);
      assertEquals((init?.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`);
      const fields = new URL(url).searchParams.get("fields") ?? "";
      return Promise.resolve(Response.json({ username: "ana.5233", ...(fields.includes("profile_pic") ? { profile_pic: pic } : {}) }));
    }
    return Promise.resolve(new Response(picBody));
  };
}

async function run(w: World, over: { copyEnabled?: boolean; fetchImpl?: typeof fetch } = {}) {
  const tasks: Promise<unknown>[] = [];
  await handleDm({
    admin: fakeAdmin(w),
    cfg: { appSecret: "s", verifyToken: "v", accessToken: TOKEN, username: "mesita" },
    supabaseUrl: BASE,
    copyEnabled: over.copyEnabled ?? true,
    fetchImpl: over.fetchImpl ?? fakeFetch(w),
    background: (t) => tasks.push(t),
    saveSizes: () => Promise.resolve(),
  }, "igsid-1", "MESITA-ABC123");
  await Promise.all(tasks);
}

Deno.test("verified with the yes and the flag: reply first, then the copy", async () => {
  const w = world();
  await run(w);
  assertEquals(w.replies.length, 1);
  assert(w.replies[0].includes("verified"));
  assert(w.graphUrls[0].includes("profile_pic"));
  assert(!w.graphUrls[0].includes(TOKEN), "the token is never in a URL");
  assertEquals(w.uploads.length, 1);
  assert(w.uploads[0].startsWith(`${UID}/instagram-photo-`) && w.uploads[0].endsWith(".jpg"));
  assert(String(w.updates[0].avatar_url).endsWith(w.uploads[0]));
});

Deno.test("flag off or no yes: profile_pic is never asked for and nothing is copied", async () => {
  for (const [w, enabled] of [[world(), false], [world({ consumer: { use_instagram_photo: false, avatar_url: null, birth_year: 1990 } }), true]] as const) {
    await run(w, { copyEnabled: enabled });
    assert(!w.graphUrls[0].includes("profile_pic"));
    assertEquals(w.uploads.length, 0);
  }
});

Deno.test("a minor or an uploaded photo: no copy, reply unchanged", async () => {
  const minor = world({ consumer: { use_instagram_photo: true, avatar_url: null, birth_year: 2012 } });
  await run(minor);
  assertEquals(minor.uploads.length, 0);
  const upload = world({ consumer: { use_instagram_photo: true, avatar_url: `${BASE}/storage/v1/object/public/consumer-avatars/${UID}/avatar-1.jpg`, birth_year: 1990 } });
  await run(upload);
  assertEquals(upload.uploads.length, 0);
  assert(upload.replies[0].includes("verified"));
});

Deno.test("a failed download or a foreign host leaves the proof and the reply alone", async () => {
  const w = world();
  await run(w, { fetchImpl: fakeFetch(w, "https://evil.example/p.jpg") });
  assertEquals(w.uploads.length, 0);
  assert(w.replies[0].includes("verified"));
  const html = world();
  await run(html, { fetchImpl: fakeFetch(html, undefined, "<html>") });
  assertEquals(html.uploads.length, 0);
});

Deno.test("race lost (an upload landed meanwhile): the new file is deleted, the upload stays", async () => {
  const w = world({ raceLost: true });
  await run(w);
  assertEquals(w.uploads.length, 1);
  assertEquals(w.removed[0], [w.uploads[0]]);
});

Deno.test("a redelivered DM (claim gone) answers unknown and copies nothing", async () => {
  const w = world({ claim: null });
  await run(w);
  assertEquals(w.uploads.length, 0);
  assert(w.replies[0].includes("isn't valid"));
});

Deno.test("a thrown fetch never logs the token or a URL", async () => {
  const w = world();
  const lines: string[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => lines.push(a.map(String).join(" "));
  try {
    await run(w, { fetchImpl: (input) => {
      const u = String(input);
      if (u.includes("/me/messages")) return Promise.resolve(new Response("{}"));
      return Promise.reject(new TypeError(`error sending request for url (${u}&access_token=${TOKEN})`));
    } });
  } finally {
    console.error = orig;
  }
  assert(lines.length > 0);
  for (const l of lines) assert(!l.includes(TOKEN) && !l.includes("access_token") && !l.includes("https://"), l);
});
