// MESITA-7481: taking a place out answers ok once the database has written it,
// and never says "nothing changed" when the write itself did not answer.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { removeOrganizationPlace } from "./organization-place-remove.ts";

const ORGANIZATION = "00000000-0000-4000-8000-000000007481";
const PLACE = "00000000-0000-4000-8000-000000000001";
const ME = "00000000-0000-4000-8000-00000000aaaa";

/** The caller owns the organization; the close runs `close`. */
function remove(close: () => Promise<unknown>, opts: { ledger?: "throws"; read?: "throws" } = {}) {
  const table = (name: string): unknown => {
    if (name === "admin_operator_events" && opts.ledger === "throws") throw new Error("ledger is down");
    if (name === "organizations" && opts.read === "throws") throw new Error("read failed");
    const chain: unknown = new Proxy(() => {}, {
      get: (_t, key) => {
        if (key === "maybeSingle") {
          return () => Promise.resolve({ data: name === "organizations" ? { id: ORGANIZATION, name: "Mine", owner_id: ME, created_at: "2026-12-19T00:00:00Z" } : null, error: null });
        }
        if (key === "then") return (ok: (v: unknown) => unknown) => ok({ data: name === "organization_places" ? [{ place_id: PLACE }] : [], error: null });
        return () => chain;
      },
    });
    return chain;
  };
  const admin = { rpc: close, from: table } as unknown as SupabaseClient;
  const user = { id: ME, email: "me@example.com", emailLower: "me@example.com" } as unknown as AuthedUser;
  return removeOrganizationPlace({ admin, user }, { organization_id: ORGANIZATION, place_id: PLACE, action: "close" });
}

Deno.test("a place the database took out answers ok when the ledger is down", async () => {
  const res = await remove(() => Promise.resolve({ data: { ok: true, code: "removed" }, error: null }), { ledger: "throws" });
  assertEquals([res.status, (await res.json()).outcome], [200, "removed"]);
});

Deno.test("a write that did not answer may have been done", async () => {
  for (const close of [() => Promise.resolve({ data: null, error: { message: "boom" } }), () => Promise.reject(new Error("connection lost"))]) {
    const res = await remove(close);
    assertEquals([res.status, (await res.json()).error], [500, "We could not confirm this. Reload before trying again."]);
  }
});

Deno.test("a failed read changed nothing", async () => {
  const res = await remove(() => Promise.reject(new Error("never reached")), { read: "throws" });
  assertEquals([res.status, (await res.json()).error], [500, "Nothing changed. Try again."]);
});
