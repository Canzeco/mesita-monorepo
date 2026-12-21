// MESITA-7481, MESITA-7554: taking a place out answers ok once the database
// has written it, never says "nothing changed" when the write itself did not
// answer, and is the owner's alone.

import { assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { removePlace } from "./place-remove.ts";

const PLACE = "00000000-0000-4000-8000-000000000001";
const ME = "00000000-0000-4000-8000-00000000aaaa";

function remove(close: () => FakeResult | Promise<FakeResult>, opts: { ledger?: "throws"; read?: "throws"; role?: "owner" | "editor" } = {}) {
  const f = fakeAdmin({
    rpc: () => close(),
    table: (op) => {
      if (op.table === "admin_operator_events" && opts.ledger === "throws") throw new Error("ledger is down");
      if (op.table === "place_members") {
        if (opts.read === "throws") return { error: { message: "read failed" } };
        return { data: { id: "seat", place_id: PLACE, consumer_id: ME, role: opts.role ?? "owner", expires_at: "infinity", revoked_at: null } };
      }
      return { data: op.single ? null : [] };
    },
  });
  const user = { id: ME, email: "me@example.com", emailLower: "me@example.com" } as unknown as AuthedUser;
  return { f, res: removePlace({ admin: f.client, user }, { place_id: PLACE, action: "close" }) };
}

Deno.test("a place the database took out answers ok when the ledger is down", async () => {
  const res = await remove(() => ({ data: { ok: true, code: "removed" } }), { ledger: "throws" }).res;
  assertEquals([res.status, (await res.json()).outcome], [200, "removed"]);
});

Deno.test("a write that did not answer may have been done", async () => {
  for (const close of [() => ({ data: null, error: { message: "boom" } }), () => Promise.reject(new Error("connection lost"))]) {
    const res = await remove(close).res;
    assertEquals([res.status, (await res.json()).error], [500, "We could not confirm this. Reload before trying again."]);
  }
});

Deno.test("a failed read changed nothing", async () => {
  const res = await remove(() => Promise.reject(new Error("never reached")), { read: "throws" }).res;
  assertEquals([res.status, (await res.json()).error], [500, "Nothing changed. Try again."]);
});

Deno.test("an editor takes nothing out", async () => {
  const w = remove(() => ({ data: { ok: true, code: "removed" } }), { role: "editor" });
  const res = await w.res;
  assertEquals([res.status, (await res.json()).code], [403, "owner_only"]);
  assertEquals(w.f.rpcs.length, 0);
});
