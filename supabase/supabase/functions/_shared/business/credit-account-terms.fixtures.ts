// Test fixtures for the stored Commerce agreement text (MESITA-5709). Tests that
// read the terms import these from here, never from a .test.ts file: Deno
// runs a test file's Deno.test calls again in every file that imports it
// (MESITA-5904).

import { type CreditAccountTerms, LOYALTY_CARDS_TERMS_TEXT, LOYALTY_CARDS_TERMS_VERSION, sha256Hex } from "./payments-terms.ts";

/** The hash of package-2026-12 that production signatures carry (read-only
 *  check against loyalty_cards_contracts, 2026-12-05). */
export const SIGNED_SHA256 = "e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b";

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
