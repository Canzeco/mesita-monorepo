// MESITA-7537: only the owner (or staff) sets a logo, a refused image is never
// stored, and only this organization's own file is ever deleted.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { DEFAULT_EDITION_CONFIG } from "../edition/edition-config.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { dropLogo } from "./organization-logo-file.ts";
import { saveOrganizationLogo } from "./organization-logo.ts";

const id = (x: string) => `00000000-0000-4000-8000-00000000${x}`;
const [ORG, OWNER, EDITOR, PLACE] = ["7537", "aaaa", "bbbb", "cccc"].map(id);
const BASE = "https://x.supabase.co/storage/v1/object/public/place-images/";
const OLD = `${BASE}organizations/${ORG}/1-old.jpg`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(32).fill(7)]);

function world(me: string, flagged: "sexual"[] = []) {
  const uploaded: string[] = [];
  const removed: string[] = [];
  const f = fakeAdmin({
    table: (op) => {
      if (op.table === "organizations") return { data: { id: ORG, name: "Org", owner_id: OWNER, logo: OLD } };
      if (op.table === "organization_places") return { data: [{ place_id: PLACE }] };
      if (op.table === "place_members") return { data: [{ id: id("5ea7"), place_id: PLACE, consumer_id: EDITOR, role: "editor", expires_at: "infinity", revoked_at: null }] };
      return { data: op.single ? null : [] };
    },
  });
  const admin = Object.assign(f.client as unknown as Record<string, unknown>, {
    storage: {
      from: () => ({
        upload: (p: string) => (uploaded.push(p), Promise.resolve({ error: null })),
        remove: (p: string[]) => (removed.push(...p), Promise.resolve({ error: null })),
        getPublicUrl: (p: string) => ({ data: { publicUrl: BASE + p } }),
      }),
    },
  }) as unknown as SupabaseClient;
  const user = { id: me, email: "a@example.com", emailLower: "a@example.com", phone: null } as unknown as AuthedUser;
  const tasks: Promise<unknown>[] = [];
  const go = async () => {
    const res = await saveOrganizationLogo({ admin, user }, ORG, new File([JPEG as BlobPart], "a.jpg"), {
      config: DEFAULT_EDITION_CONFIG, moderateImpl: () => Promise.resolve({ ok: true, flagged }), after: (t) => void tasks.push(t),
    });
    await Promise.all(tasks);
    return res;
  };
  const saves = () => f.ops.filter((o) => o.table === "organizations" && o.kind === "update");
  return { go, uploaded, removed, saves, admin };
}

Deno.test("the owner's logo is stored, saved, and the old file goes", async () => {
  const w = world(OWNER);
  const res = await w.go();
  const { logo } = await res.json();
  assertEquals([res.status, w.uploaded.length, logo], [200, 1, BASE + w.uploaded[0]]);
  assertEquals((w.saves()[0].payload as { logo: string }).logo, logo);
  assertEquals(w.removed, [`organizations/${ORG}/1-old.jpg`]);
});

Deno.test("an editor cannot set it, and nothing is stored", async () => {
  const w = world(EDITOR);
  const res = await w.go();
  assertEquals([res.status, (await res.json()).code, w.uploaded.length, w.saves().length], [403, "owner_only", 0, 0]);
});

Deno.test("a refused image is never stored and the old logo stays", async () => {
  const w = world(OWNER, ["sexual"]);
  const res = await w.go();
  assertEquals([res.status, w.uploaded.length, w.saves().length, w.removed.length], [422, 0, 0, 0]);
});

Deno.test("only a file in the organization's own folder is deleted", async () => {
  const w = world(OWNER);
  for (const url of [null, `${BASE}business/${PLACE}/1-a.jpg`, `${BASE}organizations/${PLACE}/1-a.jpg`, `${BASE}organizations/${ORG}/../x/1-a.jpg`]) {
    await dropLogo(w.admin, ORG, url);
  }
  assertEquals(w.removed, []);
});
