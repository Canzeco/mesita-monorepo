// The limit caller's promises (MESITA-5708): the key list and the seed are one
// set; a subject is an id or a hash, never a value in clear; and only an
// explicit answer from limit_take allows or refuses.

import { assert, assertEquals, assertNotEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  callerAddress,
  callerLimitSubject,
  edgeAddress,
  isLimitKey,
  LIMIT_KEYS,
  limitHashKey,
  limitSubjectHash,
  limitSubjectId,
  limitTake,
  MissingHashKeyError,
  PHONE_HASH_KEY_ENV,
  readLimitTake,
} from "./limits.ts";
import type { EFEnv } from "./auth.ts";
import { clientIp } from "../places/place-create-start.ts";

/** What the tables accept (app_limit_takes_subject_shape). */
const SUBJECT_SHAPE = /^[0-9a-f-]{32,64}$/;

function fakeAdmin(answer: { data: unknown; error: { message: string } | null }, calls: unknown[] = []): SupabaseClient {
  return {
    rpc: (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve(answer);
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

Deno.test("the key list is the seed: every key has a row, every seeded row has a key", async () => {
  const dir = new URL("../../../migrations/", import.meta.url);
  const seeded = new Set<string>();
  // In version order, so a later delete removes what an earlier insert seeded.
  const names: string[] = [];
  for await (const entry of Deno.readDir(dir)) if (entry.name.endsWith(".sql")) names.push(entry.name);
  for (const name of names.sort()) {
    const sql = await Deno.readTextFile(new URL(name, dir));
    for (const block of sql.matchAll(/insert into public\.app_limits \(key, max, window_seconds\) values([\s\S]*?);/g)) {
      for (const row of block[1].matchAll(/\('([a-z0-9_]+)',/g)) seeded.add(row[1]);
    }
    // A limit removed later (MESITA-6304) leaves by its own delete.
    for (const gone of sql.matchAll(/delete from public\.app_limits where key = '([a-z0-9_]+)'/g)) seeded.delete(gone[1]);
  }
  // Referrals ended (MESITA-8157): its row leaves with its tables, by a later
  // migration; that migration deletes this line.
  seeded.delete("partner_code_checks_per_session");
  // Rewards ended (MESITA-8196): the same, with MESITA-8169's migration.
  for (const key of ["place_notices_per_place_week", "reward_scans_per_card_hour", "reward_gives_per_card_hour"]) seeded.delete(key);
  assertEquals([...seeded].sort(), [...LIMIT_KEYS].sort());
  assert(isLimitKey("voucher_buys_per_guest_day"));
  assert(!isLimitKey("toString"));
  assert(!isLimitKey("not_a_limit"));
});

Deno.test("an id is a subject as it is; anything else is refused", () => {
  assertEquals(limitSubjectId("0B6F1C2E-7A3D-4E5F-8A9B-0C1D2E3F4A5B"), "0b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b");
  assertThrows(() => limitSubjectId("+5215512345678"));
  assertThrows(() => limitSubjectId("ana@example.com"));
  assertThrows(() => limitSubjectId(""));
});

Deno.test("a hashed subject fits the table, never holds the value, and is the same each time", async () => {
  const phone = "+5215512345678";
  const subject = await limitSubjectHash("phone-hash-key", phone);
  assert(SUBJECT_SHAPE.test(subject), subject);
  assert(!subject.includes("5215512345678"));
  assertEquals(await limitSubjectHash("phone-hash-key", phone), subject);
  assertNotEquals(await limitSubjectHash("phone-hash-key", "+5215512345679"), subject);
  assertNotEquals(await limitSubjectHash("another-key", phone), subject);
  await assertRejects(() => limitSubjectHash("", phone), MissingHashKeyError);
});

/** Runs `fn` with PHONE_HASH_KEY set to `value` (undefined: unset). */
async function withHashKey<T>(value: string | undefined, fn: () => Promise<T> | T): Promise<T> {
  const before = Deno.env.get(PHONE_HASH_KEY_ENV);
  if (value === undefined) Deno.env.delete(PHONE_HASH_KEY_ENV);
  else Deno.env.set(PHONE_HASH_KEY_ENV, value);
  try {
    return await fn();
  } finally {
    if (before === undefined) Deno.env.delete(PHONE_HASH_KEY_ENV);
    else Deno.env.set(PHONE_HASH_KEY_ENV, before);
  }
}

Deno.test("MESITA-5905: the hash key is PHONE_HASH_KEY; unset or blank fails closed (auth/abuse)", async () => {
  assertEquals(await withHashKey("phone-hash-key", () => limitHashKey()), "phone-hash-key");
  await withHashKey(undefined, () => assertThrows(() => limitHashKey(), MissingHashKeyError));
  await withHashKey("   ", () => assertThrows(() => limitHashKey(), MissingHashKeyError));
});

Deno.test("MESITA-5905: a caller hashed by address is keyed on PHONE_HASH_KEY, never the service-role key", async () => {
  const env = { url: "http://127.0.0.1:1", anonKey: "anon", serviceKey: "service-role-key" } as EFEnv;
  const req = () => new Request("http://x/", { headers: { "cf-connecting-ip": "203.0.113.7" } });
  const subject = await withHashKey("phone-hash-key", () => callerLimitSubject(req(), env, null));
  assertEquals(subject, await limitSubjectHash("phone-hash-key", "address:203.0.113.7"));
  assertNotEquals(subject, await limitSubjectHash("service-role-key", "address:203.0.113.7"));
  await withHashKey(undefined, () => assertRejects(() => callerLimitSubject(req(), env, null), MissingHashKeyError));
});

// MESITA-3306, MESITA-3535 (auth/abuse): x-forwarded-for arrives as the client
// wrote it, so a forged one never changes whose count a take is, or a limit
// could be dodged. Moved here from bills/charge.test.ts (MESITA-7089).
Deno.test("a forged x-forwarded-for never changes the caller's address or the hashed subject", async () => {
  const env = { url: "http://127.0.0.1:1", anonKey: "anon", serviceKey: "service-role-key" } as EFEnv;
  const req = (headers: Record<string, string>) => new Request("http://x/", { headers });
  const plain = { "cf-connecting-ip": "203.0.113.7" };
  const forged = { "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "6.6.6.6" };
  assertEquals(callerAddress(req(forged)), "203.0.113.7");
  assertEquals(callerAddress(req({ "x-real-ip": "198.51.100.9", "x-forwarded-for": "1.1.1.1" })), "198.51.100.9");
  assertEquals(callerAddress(req({ "x-forwarded-for": "1.1.1.1" })), null);
  await withHashKey("phone-hash-key", async () => {
    assertEquals(await callerLimitSubject(req(forged), env, null), await callerLimitSubject(req(plain), env, null));
    assertEquals(await callerLimitSubject(req({ "x-forwarded-for": "1.1.1.1" }), env, null), null);
  });
});

Deno.test("only an explicit answer allows or refuses", () => {
  assertEquals(readLimitTake({ ok: true, code: "ok", used: 1, max: 10 }), { status: "allowed" });
  assertEquals(readLimitTake({ ok: true, code: "off" }), { status: "allowed" });
  assertEquals(readLimitTake({ ok: true, code: "no_limit" }), { status: "allowed" });
  assertEquals(readLimitTake({ ok: false, code: "limit", max: 10, retry_at: "2026-12-04T10:00:00+00:00" }), {
    status: "refused",
    retryAt: "2026-12-04T10:00:00+00:00",
  });
  assertEquals(readLimitTake({ ok: false, code: "limit", max: 10, retry_at: null }), { status: "refused", retryAt: null });
  for (const raw of [null, undefined, true, false, "ok", [], {}, { ok: "true" }, { ok: false }, { ok: false, code: "other" }]) {
    assertEquals(readLimitTake(raw).status, "failed", JSON.stringify(raw));
  }
});

Deno.test("limitTake calls limit_take with the key and the subject, and a failed call is not a yes", async () => {
  const calls: unknown[] = [];
  const subject = limitSubjectId("0b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b");
  const ok = await limitTake(fakeAdmin({ data: { ok: true, code: "ok" }, error: null }, calls), "voucher_buys_per_guest_day", subject);
  assertEquals(ok, { status: "allowed" });
  assertEquals(calls, [["limit_take", { p_key: "voucher_buys_per_guest_day", p_subject: subject }]]);
  const failed = await limitTake(fakeAdmin({ data: null, error: { message: "boom" } }), "voucher_buys_per_guest_day", subject);
  assertEquals(failed, { status: "failed", error: "limit_take: boom" });
});

// MESITA-7955 (auth/abuse): the address keys a stored rate-limit hash, so the
// request door, the headers door and the place-creation door (clientIp) must
// name the same string for the same headers, or a caller changes bucket.
Deno.test("callerAddress, edgeAddress and clientIp name one address for every header shape", () => {
  const shapes: Array<[Record<string, string>, string | null]> = [
    [{ "cf-connecting-ip": "203.0.113.7" }, "203.0.113.7"],
    [{ "cf-connecting-ip": "203.0.113.7", "x-real-ip": "198.51.100.9" }, "203.0.113.7"],
    [{ "x-real-ip": "198.51.100.9" }, "198.51.100.9"],
    [{ "cf-connecting-ip": "  203.0.113.7  " }, "203.0.113.7"],
    [{ "cf-connecting-ip": "   ", "x-real-ip": " 198.51.100.9 " }, "198.51.100.9"],
    [{ "cf-connecting-ip": "", "x-real-ip": "" }, null],
    [{ "cf-connecting-ip": "2001:DB8::Ab" }, "2001:DB8::Ab"],
    [{ "cf-connecting-ip": "203.0.113.7, 6.6.6.6" }, "203.0.113.7, 6.6.6.6"],
    [{ "x-forwarded-for": "6.6.6.6, 203.0.113.7" }, null],
    [{}, null],
  ];
  for (const [headers, want] of shapes) {
    assertEquals(edgeAddress(new Headers(headers)), want);
    assertEquals(callerAddress(new Request("http://x/", { headers })), want);
    assertEquals(clientIp(new Headers(headers)), want ?? "unknown");
  }
});

// MESITA-8186 (abuse): Mesita Go's server names its visitor. Without Go's
// secret the name is ignored, or anyone could pick whose count a limit is.
Deno.test("Go's visitor counts only with one of Go's secrets; a proven call with no visitor counts for nobody", () => {
  const [old, now] = ["o".repeat(40), "n".repeat(40)];
  const before = Deno.env.get("GO_SERVER_SECRETS");
  const seen = (headers: Record<string, string>) => edgeAddress(new Headers({ "cf-connecting-ip": "76.76.21.21", ...headers }));
  const visitor = { "x-go-visitor": "203.0.113.7" };
  try {
    Deno.env.set("GO_SERVER_SECRETS", `${old}, ${now}`);
    assertEquals(seen({ ...visitor, "x-go-secret": old }), "203.0.113.7");
    assertEquals(seen({ ...visitor, "x-go-secret": now }), "203.0.113.7");
    assertEquals(seen(visitor), "76.76.21.21");
    assertEquals(seen({ ...visitor, "x-go-secret": "x".repeat(40) }), "76.76.21.21");
    assertEquals(seen({ "x-go-secret": now }), null);
    assertEquals(seen({ "x-go-secret": now, "x-go-visitor": "anyone" }), null);
    // No secret set, or one too short to be one: nobody is Go.
    for (const unset of ["", ",", "short"]) {
      Deno.env.set("GO_SERVER_SECRETS", unset);
      assertEquals(seen({ ...visitor, "x-go-secret": "short" }), "76.76.21.21");
    }
  } finally {
    if (before === undefined) Deno.env.delete("GO_SERVER_SECRETS");
    else Deno.env.set("GO_SERVER_SECRETS", before);
  }
});
