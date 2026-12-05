// The Credit Account text is stored and versioned (MESITA-5709). Legal path:
// the text an owner is shown and the sha256 stored with the signature come
// from the newest row of credit_account_terms, never from a constant. The
// constant stays only as the seed's source; this pins seed = constant byte
// for byte, so the hash every stored signature carries still matches.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type CreditAccountTerms, LOYALTY_CARDS_TERMS_TEXT, LOYALTY_CARDS_TERMS_VERSION, readCurrentTerms, sha256Hex } from "./payments.ts";

/** The hash of package-2026-12 that production signatures carry (read-only
 *  check against loyalty_cards_contracts, 2026-12-05). */
const SIGNED_SHA256 = "e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b";

/** A stored version, its sha256 computed as the table's CHECK does. */
export async function storedTerms(version: string, text: string): Promise<CreditAccountTerms> {
  return { version, text, sha256: await sha256Hex(text) };
}

/** The seeded row, as the migration stores it. */
export const SEEDED: CreditAccountTerms = { version: LOYALTY_CARDS_TERMS_VERSION, text: LOYALTY_CARDS_TERMS_TEXT, sha256: SIGNED_SHA256 };

/** The read readCurrentTerms makes, over `current` (the newest row; null =
 *  none stored). Records the order and limit asked for. */
export function termsRead(current: () => CreditAccountTerms | null, error: { message: string } | null = null) {
  const asked: string[] = [];
  const chain = {
    select: (cols: string) => (asked.push(`select ${cols}`), chain),
    order: (col: string, o: { ascending: boolean }) => (asked.push(`order ${col} ${o.ascending ? "asc" : "desc"}`), chain),
    limit: (n: number) => (asked.push(`limit ${n}`), chain),
    maybeSingle: () => Promise.resolve(error ? { data: null, error } : { data: current(), error: null }),
  };
  return { chain, asked };
}

async function seedFromMigration(): Promise<{ version: string; text: string }> {
  const dir = new URL("../../../migrations/", import.meta.url);
  let file: string | null = null;
  for await (const e of Deno.readDir(dir)) if (e.name.endsWith("_credit_account_terms.sql")) file = e.name;
  if (!file) throw new Error("the credit_account_terms migration is missing");
  const sql = await Deno.readTextFile(new URL(file, dir));
  const m = sql.match(/\('([a-z0-9-]+)', \$terms\$([\s\S]*?)\$terms\$\)/);
  if (!m) throw new Error("no seeded version in the migration");
  return { version: m[1], text: m[2] };
}

Deno.test("the seed is the constant, byte for byte, and hashes to what places signed", async () => {
  const seed = await seedFromMigration();
  assertEquals(seed.version, LOYALTY_CARDS_TERMS_VERSION);
  assertEquals(seed.text, LOYALTY_CARDS_TERMS_TEXT);
  assertEquals(await sha256Hex(seed.text), SIGNED_SHA256);
});

Deno.test("the current version is the newest stored row, its text and stored sha256", async () => {
  const v2 = await storedTerms("package-2027-01", "Mesita credits agreement (version package-2027-01).");
  const read = termsRead(() => v2);
  const terms = await readCurrentTerms({ from: (t: string) => (assertEquals(t, "credit_account_terms"), read.chain) } as unknown as SupabaseClient);
  assertEquals(terms, v2);
  assertEquals(read.asked, ["select version, text, sha256", "order seq desc", "limit 1"]);
});

Deno.test("no stored version or a failed read throws: no caller falls back to a text of its own", async () => {
  const none = termsRead(() => null);
  await assertRejects(() => readCurrentTerms({ from: () => none.chain } as unknown as SupabaseClient), Error, "no version stored");
  const boom = termsRead(() => SEEDED, { message: "boom" });
  await assertRejects(() => readCurrentTerms({ from: () => boom.chain } as unknown as SupabaseClient), Error, "credit_account_terms: boom");
});
