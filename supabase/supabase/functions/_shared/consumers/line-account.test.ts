// _shared/consumers/line-account.test.ts — who Mesita Line may ring back and
// whose tables move (MESITA-7191). A wrong answer dials a premium number, or
// hands one person's reservations to another.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { callBackPhone, claimLineTables, lineAccount, linePhone } from "./line-account.ts";

Deno.test("callBackPhone: only a whole, visible number in a country Mesita rings", () => {
  assertEquals(callBackPhone("+528112345678"), { phone: "+528112345678" });
  assertEquals(callBackPhone("+5218112345678"), { phone: "+528112345678" });
  for (const hidden of [undefined, "", "anonymous", "Restricted", "+266696687", "8112345678"]) {
    assertEquals(callBackPhone(hidden), { refused: "hidden" }, String(hidden));
  }
  // Cuba, Jamaica (+1 876) and a satellite line: classic premium routes.
  for (const far of ["+5351234567", "+18765550100", "+881612345678"]) {
    assertEquals(callBackPhone(far), { refused: "country" }, far);
  }
  assertEquals(linePhone("528112345678"), "+528112345678");
});

/** A client that holds `rows` by line_phone and records what is made. */
function fake(opts: { existing?: string; raceWinner?: string }) {
  const log: string[] = [];
  let reads = 0;
  const admin = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            reads += 1;
            const id = opts.existing ?? (reads > 1 ? opts.raceWinner : undefined);
            return Promise.resolve({ data: id ? { id } : null, error: null });
          },
        }),
      }),
    }),
    auth: {
      admin: {
        createUser: (u: Record<string, unknown>) => {
          // An Auth phone would let the number read as proved.
          log.push(`create phone=${"phone" in u}`);
          return Promise.resolve({ data: { user: { id: "new" } }, error: null });
        },
        deleteUser: (id: string) => {
          log.push(`delete ${id}`);
          return Promise.resolve({ data: null, error: null });
        },
      },
    },
    rpc: (fn: string, args?: Record<string, unknown>) => {
      if (fn === "consumer_code_generate") return Promise.resolve({ data: "0000-0001", error: null });
      if (fn === "consumer_line_claim") log.push(`claim ${args?.p_consumer_id} ${args?.p_phone}`);
      // On consumers.phone it would block the real owner from saving it.
      if (fn === "consumer_write") log.push(`write phone=${"phone" in (args?.p_consumer as object)}`);
      if (fn === "consumer_write" && opts.raceWinner) return Promise.resolve({ data: null, error: { code: "23505", message: "taken" } });
      return Promise.resolve({ data: 1, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, log };
}

Deno.test("lineAccount: one account a number, never with the phone in Auth, and no leftover on a race", async () => {
  const name = { first: "Luis", last: "Peña" };
  const known = fake({ existing: "old" });
  assertEquals(await lineAccount(known.admin, "+528112345678", name), "old");
  assertEquals(known.log, []);

  const fresh = fake({});
  assertEquals(await lineAccount(fresh.admin, "+528112345678", name), "new");
  assertEquals(fresh.log, ["create phone=false", "write phone=false"]);

  const raced = fake({ raceWinner: "first" });
  assertEquals(await lineAccount(raced.admin, "+528112345678", name), "first");
  assertEquals(raced.log, ["create phone=false", "write phone=false", "delete new"]);

  const broken = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: "down" } }) }) }) }) };
  await assertRejects(() => lineAccount(broken as unknown as SupabaseClient, "+528112345678", name));
});

Deno.test("claimLineTables: the proved number, in the line's own spelling; no number asks nothing", async () => {
  const c = fake({});
  await claimLineTables(c.admin, "me", "528112345678");
  await claimLineTables(c.admin, "me", "");
  assertEquals(c.log, ["claim me +528112345678"]);
});
