// Business › Payments: the Commerce account, its stored versions and a
// place's live signature (MESITA-3589, MESITA-5709). Split from payments.ts (MESITA-7042).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";

/** The place's credits agreement (MESITA-3589), "the Commerce account".
 *  v2, `package-2026-11` (Pato, gate uc2a, MESITA-5134): Mesita sets one
 *  package for every place, within ceilings (each voucher bonus at most
 *  +50 %, cashback at most 10 %, the cashback_defaults CHECKs); a change
 *  applies to vouchers bought after it, never to credit already held.
 *  `draft-2026-11` was v1. v3, `package-2026-12` (MESITA-5409): the
 *  placeholder sentence is gone; the agreement says how credit lines bound
 *  what a place may sell.
 *
 *  MESITA-5709: the text lives in `credit_account_terms`, one row per
 *  version; the current version is the newest row (readCurrentTerms). These
 *  two constants are ONLY the seed's source (migration
 *  20270126090900_credit_account_terms.sql), pinned equal to it by
 *  credit-account-terms.test.ts. No reader compares against them: a new
 *  version is a new row and goes live without a deploy. */
export const LOYALTY_CARDS_TERMS_VERSION = "package-2026-12";
/** The seed text of `package-2026-12`, byte for byte.
 *
 *  MESITA-5895: never edit this text. Places signed its sha256, and
 *  LOYALTY_CARDS_SIGNED_TEXTS shows a signature only the text that hash was
 *  made from. A new agreement is a new version: a new credit_account_terms
 *  row (and version string), with this text left as it is; once a newer
 *  version replaces the current one, add the replaced text to
 *  LOYALTY_CARDS_SIGNED_TEXTS under its sha256 so its signatures still open. */
export const LOYALTY_CARDS_TERMS_TEXT = [
  "Mesita credits agreement (version package-2026-12).",
  "1. Offers. Mesita sets one package of offers for every place on Mesita, within these ceilings: any voucher bonus at most +50%, cashback at most 10%. A change applies to vouchers bought after it, never to credit guests already hold. You turn each offer on or off.",
  "2. Your guests' credit is your debt. Credit guests buy here is owed by your place. You honour it for in-person visits here, at its full value, and it never expires. You pay the bonus in food: guests spend their credit here.",
  "3. Credit lines. You sell credit only up to the total of your approved credit lines. You request a line once your Stripe account takes payments; each line states its own terms and Mesita's fee range, and you sign it when you send it.",
  "4. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.",
  "5. Currency. Your credits run in your place's currency, fixed when you sign.",
  "6. Ending. You can turn offers off at any time. Credit already sold stays owed and honoured.",
].join("\n\n");

/** `package-2026-12-2` (MESITA-7239): the account comes with one credit line of
 *  US$10,000 a place. Byte for byte the text its migration stores
 *  (20270205150000_credit_account_included_line.sql). Never edited. */
export const CREDIT_ACCOUNT_INCLUDED_VERSION = "package-2026-12-2";
export const CREDIT_ACCOUNT_INCLUDED_TEXT = [
  "Mesita credits agreement (version package-2026-12-2).",
  "1. Offers. Mesita sets one package of offers for every place on Mesita, within these ceilings: any voucher bonus at most +50%, cashback at most 10%. A change applies to vouchers bought after it, never to credit guests already hold. You turn each offer on or off.",
  "2. Your guests' credit is your debt. Credit guests buy here is owed by your place. You honour it for in-person visits here, at its full value, and it never expires. You pay the bonus in food: guests spend their credit here.",
  "3. Your credit line. This account comes with one credit line of US$10,000 for this place. Each branch has its own account and its own line. The line is the most prepaid credit, the bonus included, that your guests may hold here at once. It is converted to your place's currency at the European Central Bank (ECB) rate of the day you sign, and that local amount never changes. When your guests hold that much, new sales pause until they spend some of it. Mesita may add a line, or end one with a note saying why; credit already sold stays owed and honoured.",
  "4. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your line. Mesita may change the fee inside that range with 30 days' notice.",
  "5. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.",
  "6. Currency. Your credits run in your place's currency, fixed when you sign.",
  "7. Ending. You can turn offers off at any time. Credit already sold stays owed and honoured.",
].join("\n\n");

/** `package-2026-12-3` (MESITA-7260): signed before Stripe, so the line opens
 *  once Stripe takes payments, at that day's rate. Byte for byte the text its
 *  migration stores (20270205170000_credit_account_before_stripe.sql). Never edited. */
export const CREDIT_ACCOUNT_FIRST_VERSION = "package-2026-12-3";
export const CREDIT_ACCOUNT_FIRST_TEXT = [
  "Mesita credits agreement (version package-2026-12-3).",
  "In plain words. Mesita lets your guests pay your place today for food they eat later. The money goes to your place's own Stripe account. In return your place owes your guests that credit, plus a bonus, and repays it in food at your normal menu prices. This is a first, short agreement. Mesita will later ask you to sign a full contract; until you do, this one holds.",
  "1. Offers. Mesita sets one package of offers for every place on Mesita, and no voucher bonus goes above +50%. A change applies to vouchers bought after it, never to credit guests already hold. You turn each offer on or off.",
  "2. Your guests' credit is your debt. Credit guests buy here is owed by your place, not by Mesita. You honour it for in-person visits here, at its full value and at your normal menu prices, and it never expires. You pay the bonus in food: guests spend their credit here.",
  "3. Your credit line. This account comes with one credit line of US$10,000 for this place. Each branch has its own account and its own line. The line is the most prepaid credit, the bonus included, that your guests may hold here at once. It opens once you have signed and your Stripe account takes payments. It is converted to your place's currency at the European Central Bank (ECB) rate of the day it opens, and that local amount never changes. When your guests hold that much, new sales pause until they spend some of it. Mesita may add a line, or end one with a note saying why; credit already sold stays owed and honoured.",
  "4. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your line. Mesita may change the fee inside that range with 30 days' notice.",
  "5. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.",
  "6. Currency. Your credits run in your place's currency, fixed when you sign.",
  "7. Ending. You can turn offers off at any time. Credit already sold stays owed and honoured.",
].join("\n\n");

/** `package-2026-12-4` (MESITA-7407): the agreement names no amount; the owner
 *  requests a balance limit apart. Byte for byte the text its migration stores
 *  (20270206100000_balance_limit.sql). Never edited. */
export const CREDIT_ACCOUNT_LIMIT_VERSION = "package-2026-12-4";
export const CREDIT_ACCOUNT_LIMIT_TEXT = [
  "Mesita credits agreement (version package-2026-12-4).",
  "In plain words. Mesita lets your guests pay your place today for food they eat later. The money goes to your place's own Stripe account. In return your place owes your guests that prepaid balance, plus a bonus, and repays it in food at your normal menu prices. This is a first, short agreement. Mesita will later ask you to sign a full contract; until you do, this one holds.",
  "1. Offers. Mesita sets one package of offers for every place on Mesita, and no voucher bonus goes above +50%. A change applies to vouchers bought after it, never to balance guests already hold. You turn each offer on or off.",
  "2. Your guests' prepaid balance is your debt. Balance guests buy here is owed by your place, not by Mesita. You honour it for in-person visits here, at its full value and at your normal menu prices, and it never expires. You pay the bonus in food: guests spend their balance here.",
  "3. Your balance limit. The balance limit is the most prepaid balance, the bonus included, that your guests may hold here at once. This agreement does not set it: you request one, and Mesita approves or rejects it. You sell nothing in advance until a balance limit is live. Each branch has its own account and its own limit. While this account is open the limit can grow and never goes down. When your guests hold that much, new sales pause until they spend some of it.",
  "4. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your balance limit request. Mesita may change the fee inside that range with 30 days' notice.",
  "5. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.",
  "6. Currency. Your guests' balance runs in your place's currency, fixed when you sign.",
  "7. Ending. You can turn offers off at any time. Balance already sold stays owed and honoured.",
].join("\n\n");

/** Every text a place has signed, by the sha256 stored with the signature
 *  (MESITA-5604): the Credit page's "View agreement" shows the text that was
 *  signed, never a newer one. A new version adds its text here and keeps the
 *  old ones; payments.test.ts checks each hash against its text. v1 and v2
 *  are the texts of their commits (14833a8c2^, a4310adf4^), whose hashes
 *  match the stored signatures. */
export const LOYALTY_CARDS_SIGNED_TEXTS: Readonly<Record<string, { version: string; text: string }>> = {
  edb7ba7adc53565fad38ff019b625a733419d3a410f2dcb6ec5d58b41d4ebaec: {
    version: "draft-2026-11",
    text: "The full agreement will be added before launch.",
  },
  "8451cba5116c385a189889f9c6ad3ce563b1e9e891b163096222d4e61d191b2f": {
    version: "package-2026-11",
    text:
      "Mesita sets one package of offers for every place on Mesita, within these ceilings: any voucher bonus at most +50%, cashback at most 10%. A change applies to vouchers bought after it, never to credit guests already hold. You pay the bonus in food: guests spend their credit here. The full agreement will be added before launch.",
  },
  e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b: {
    version: LOYALTY_CARDS_TERMS_VERSION,
    text: LOYALTY_CARDS_TERMS_TEXT,
  },
  "e27b3fb8ea5f021bafe73aeae40145cfd04d63d490903549c7210eabb14ae4fa": {
    version: CREDIT_ACCOUNT_INCLUDED_VERSION,
    text: CREDIT_ACCOUNT_INCLUDED_TEXT,
  },
  "7c52742939c0f9dd35702e879a81a5ae1e4fb9406fbbb5b59313bdd5a71b3847": {
    version: CREDIT_ACCOUNT_FIRST_VERSION,
    text: CREDIT_ACCOUNT_FIRST_TEXT,
  },
  "9b3139b037b9a9b09f1e6169259e9b177ccd291eef4494d689e52427bd54c049": {
    version: CREDIT_ACCOUNT_LIMIT_VERSION,
    text: CREDIT_ACCOUNT_LIMIT_TEXT,
  },
};

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** The current Commerce account terms (MESITA-5709): the newest stored
 *  version. `sha256` is the stored one, which the table checks against
 *  `text`. */
export type CreditAccountTerms = { version: string; text: string; sha256: string };

/** The newest row of credit_account_terms. Throws when the read fails or no
 *  version is stored: a caller never falls back to a text of its own. */
export async function readCurrentTerms(admin: SupabaseClient): Promise<CreditAccountTerms> {
  const { data, error } = await admin.from("credit_account_terms").select("version, text, sha256")
    .order("seq", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`credit_account_terms: ${error.message}`);
  if (!data) throw new Error("credit_account_terms: no version stored");
  return data as CreditAccountTerms;
}

/** `signed`: a live agreement at the CURRENT version (MESITA-5134); a place
 *  signed at an older one reads `signed: false, outdated: true` and must
 *  re-sign before Offers turns on (offers already on stay on). The database
 *  guard accepts any version: the door is the stricter one.
 *  MESITA-5604: `signed_by_email` and `signed_text` are the live signature's
 *  own: its signer and the exact text whose hash it stored, null when no
 *  known text has that hash (the page then shows no text, never another).
 *  `current_version` is the stored current version it was read against.
 *  MESITA-5895: a signature Mesita staff made for the place (signer_role
 *  superadmin) reads `signed_by_mesita` and no email: the page says "by
 *  Mesita", never a staff member's address. */
export type ContractView = {
  signed: boolean;
  outdated: boolean;
  signed_at: string | null;
  terms_version: string | null;
  signed_by_email: string | null;
  signed_by_mesita: boolean;
  signed_text: string | null;
  current_version: string;
  /** MESITA-7108: the live signature is a former owner's. The place reads
   *  unsigned, and the old signature (its date, email and text) is not the new
   *  owner's to read. */
  new_owner: boolean;
};

type ContractRow = {
  signed_at?: string | null;
  terms_version?: string | null;
  signed_by_email?: string | null;
  signer_role?: string | null;
  text_sha256?: string | null;
  owner_current?: boolean | null;
};

/** The text a signature stored the hash of, when its version agrees: the
 *  stored current version's text when it is that one, else a known older
 *  text. */
export function signedTextOf(
  row: Pick<ContractRow, "terms_version" | "text_sha256"> | null,
  terms?: CreditAccountTerms | null,
): string | null {
  if (!row?.text_sha256) return null;
  if (terms && row.text_sha256 === terms.sha256 && row.terms_version === terms.version) return terms.text;
  const hit = LOYALTY_CARDS_SIGNED_TEXTS[row.text_sha256];
  return hit && hit.version === row.terms_version ? hit.text : null;
}

/** Pure: a live row (or none) as the view, against the current version. */
export function contractViewOf(
  row: ContractRow | null,
  currentVersion: string,
  terms?: CreditAccountTerms | null,
): ContractView {
  if (row?.owner_current === false) return { ...contractViewOf(null, currentVersion), new_owner: true };
  const current = !!row && row.terms_version === currentVersion;
  const mesita = row?.signer_role === "superadmin";
  return {
    signed: current,
    outdated: !!row && !current,
    signed_at: row?.signed_at ?? null,
    terms_version: row?.terms_version ?? null,
    signed_by_email: mesita ? null : row?.signed_by_email ?? null,
    signed_by_mesita: mesita,
    signed_text: signedTextOf(row, terms),
    current_version: currentVersion,
    new_owner: false,
  };
}

/** The live agreement of the place's open Commerce account (MESITA-7123)
 *  against the current stored version. Pass
 *  `terms` (or its pending read) when the caller reads it too: one read, one
 *  version. */
export async function readContract(
  admin: SupabaseClient,
  placeId: string,
  terms?: CreditAccountTerms | Promise<CreditAccountTerms>,
): Promise<ContractView> {
  const [current, { data, error }] = await Promise.all([
    terms ?? readCurrentTerms(admin),
    admin.from("loyalty_cards_contracts").select(`signed_at, terms_version, signed_by_email, signer_role, text_sha256, owner_current, ${OPEN_ACCOUNT}`)
      .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").is("ended_at", null).maybeSingle(),
  ]);
  if (error) throw new Error(`loyalty_cards_contracts: ${error.message}`);
  return contractViewOf(data as ContractRow | null, current.version, current);
}
