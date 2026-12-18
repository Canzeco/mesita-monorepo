// The Commerce account terms are stored and versioned (MESITA-5709). Legal path:
// the text an owner is shown and the sha256 stored with the signature come
// from the newest row of credit_account_terms, never from a constant. The
// constant stays only as the seed's source; this pins seed = constant byte
// for byte, so the hash every stored signature carries still matches.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CREDIT_ACCOUNT_FIRST_TEXT, CREDIT_ACCOUNT_FIRST_VERSION, CREDIT_ACCOUNT_INCLUDED_TEXT, CREDIT_ACCOUNT_INCLUDED_VERSION, CREDIT_ACCOUNT_LIMIT_TEXT, CREDIT_ACCOUNT_LIMIT_VERSION, LOYALTY_CARDS_SIGNED_TEXTS, LOYALTY_CARDS_TERMS_TEXT, LOYALTY_CARDS_TERMS_VERSION, readCurrentTerms, sha256Hex } from "./payments-terms.ts";
import { SEEDED, SIGNED_SHA256, storedTerms, termsRead } from "./credit-account-terms.fixtures.ts";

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

Deno.test("the US$10,000 text is the migration's, byte for byte, and its signatures open (MESITA-7239)", async () => {
  const sql = await Deno.readTextFile(new URL("../../../migrations/20270205150000_credit_account_included_line.sql", import.meta.url));
  const m = sql.match(/\('([a-z0-9-]+)', \$terms\$([\s\S]*?)\$terms\$\)/);
  assertEquals([m?.[1], m?.[2]], [CREDIT_ACCOUNT_INCLUDED_VERSION, CREDIT_ACCOUNT_INCLUDED_TEXT]);
  assertEquals(LOYALTY_CARDS_SIGNED_TEXTS[await sha256Hex(CREDIT_ACCOUNT_INCLUDED_TEXT)]?.version, CREDIT_ACCOUNT_INCLUDED_VERSION);
});

Deno.test("the text signed before Stripe is the migration's, byte for byte, and its signatures open (MESITA-7260)", async () => {
  const sql = await Deno.readTextFile(new URL("../../../migrations/20270205170000_credit_account_before_stripe.sql", import.meta.url));
  const m = sql.match(/\('([a-z0-9-]+)', \$terms\$([\s\S]*?)\$terms\$\)/);
  assertEquals([m?.[1], m?.[2]], [CREDIT_ACCOUNT_FIRST_VERSION, CREDIT_ACCOUNT_FIRST_TEXT]);
  assertEquals(LOYALTY_CARDS_SIGNED_TEXTS[await sha256Hex(CREDIT_ACCOUNT_FIRST_TEXT)]?.version, CREDIT_ACCOUNT_FIRST_VERSION);
});

Deno.test("the text that names no amount is the migration's, byte for byte, and its signatures open (MESITA-7407)", async () => {
  const sql = await Deno.readTextFile(new URL("../../../migrations/20270206100000_balance_limit.sql", import.meta.url));
  const m = sql.match(/\('([a-z0-9-]+)', \$terms\$([\s\S]*?)\$terms\$\)/);
  assertEquals([m?.[1], m?.[2]], [CREDIT_ACCOUNT_LIMIT_VERSION, CREDIT_ACCOUNT_LIMIT_TEXT]);
  assertEquals(LOYALTY_CARDS_SIGNED_TEXTS[await sha256Hex(CREDIT_ACCOUNT_LIMIT_TEXT)]?.version, CREDIT_ACCOUNT_LIMIT_VERSION);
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
