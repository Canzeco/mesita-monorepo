// The account Mesita Line makes for a caller who has none (MESITA-7191; Pato,
// 2026-12-16: "Let anyone book").
//
// A reservation needs an owner, so the calling number gets a consumers row
// marked by consumers.line_phone. It only holds the tables booked by phone:
//
//   - A caller id can be faked, so the number is UNVERIFIED. The Auth user
//     behind the row has no phone at all (only an address nobody can read),
//     so phoneVerified() is false for it, nobody signs in to it, and the
//     guest lane never reads a table or a name out to that number.
//   - When a person proves the number by SMS, in any way of signing in,
//     claimLineTables gives them the tables and the line's account goes.
//     The line's account holds the number only in line_phone, never in Auth
//     or consumers.phone, so it cannot stand in the way of the real owner
//     signing up with it, saving it or verifying it. The call back reads the
//     number from the reservation (consumer_phone).
//   - Mesita rings these numbers back, so only the countries a sign-in code
//     is texted to: a faked caller id must not make Mesita dial a premium
//     line.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { writeConsumer } from "./consumer-doc.ts";
import { signInDestinationAllowed, signInPhone } from "./sign-in-code.ts";

/** The domain of a line account's Auth address; `.invalid` never resolves. */
const LINE_EMAIL_DOMAIN = "@line.mesita.invalid";

/** A number as the line keeps it: E.164, Mexico's old +521 read as +52 so one
 *  phone is one account. Null when it is no phone number. */
export function linePhone(raw: unknown): string | null {
  const phone = signInPhone(raw);
  return phone ? phone.replace(/^\+521(\d{10})$/, "+52$1") : null;
}

/** The number a caller can be rung back on, or why not: `hidden` (withheld or
 *  no E.164 number) or `country` (one Mesita does not ring). */
export function callBackPhone(raw: unknown): { phone: string } | { refused: "hidden" | "country" } {
  if (typeof raw !== "string" || !raw.trim().startsWith("+")) return { refused: "hidden" };
  const phone = linePhone(raw);
  // +266696687 spells ANONYMOUS: what some carriers send for a hidden number.
  if (!phone || phone === "+266696687") return { refused: "hidden" };
  return signInDestinationAllowed(phone) ? { phone } : { refused: "country" };
}

async function readLineAccount(admin: SupabaseClient, phone: string): Promise<string | null> {
  const { data, error } = await admin.from("consumers").select("id").eq("line_phone", phone).maybeSingle();
  if (error) throw new Error(`line account unread: ${error.message}`);
  return (data as { id?: string } | null)?.id ?? null;
}

/** The account that holds this number's tables, made on its first booking. */
export async function lineAccount(
  admin: SupabaseClient,
  phone: string,
  name: { first: string; last: string },
): Promise<string> {
  const existing = await readLineAccount(admin, phone);
  if (existing) return existing;

  const { data, error } = await admin.auth.admin.createUser({
    email: `line-${crypto.randomUUID()}${LINE_EMAIL_DOMAIN}`,
    app_metadata: { made_by: "mesita_line" },
  });
  const id = data?.user?.id;
  if (error || !id) throw new Error(`line account not made: ${error?.message ?? "no user"}`);
  let why = "no unique code";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = await admin.rpc("consumer_code_generate");
    if (code.error) {
      why = code.error.message;
      break;
    }
    const inserted = await writeConsumer(admin, {
      mode: "insert",
      id,
      patch: { code: code.data as string, line_phone: phone, first_name: name.first, last_name: name.last, social_private: true },
    });
    if (inserted.ok) return id;
    why = inserted.error;
    if (inserted.code !== "23505") break;
    // Taken: the number by a call at the same moment, or only the code.
    const other = await readLineAccount(admin, phone);
    if (other) {
      await admin.auth.admin.deleteUser(id);
      return other;
    }
  }
  await admin.auth.admin.deleteUser(id);
  throw new Error(`line account not made: ${why}`);
}

/** Gives a guest the tables booked by phone under the number they just proved
 *  (`provedPhone` is the Auth user's own, never a typed one). Best effort: a
 *  failure is logged and the next profile read tries again. */
export async function claimLineTables(admin: SupabaseClient, consumerId: string, provedPhone: string): Promise<void> {
  const phone = linePhone(provedPhone);
  if (!phone) return;
  try {
    const { error } = await admin.rpc("consumer_line_claim", { p_consumer_id: consumerId, p_phone: phone });
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error("[line-account]", JSON.stringify({ outcome: "claim_failed", error: errorMessage(err) }));
  }
}
