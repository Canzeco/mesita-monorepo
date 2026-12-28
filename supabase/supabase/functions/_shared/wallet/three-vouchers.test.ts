// MESITA-8092 — the migration's "Medium starts where Small is" UPDATE writes a
// money switch on live places, under two guards that RAISE. pgTAP cannot run
// a migration a second time, so tests/database/three_vouchers.test.sql runs a
// copy of the statement against guarded places. This pins the copy to the
// migration, word for word, and pins the filters that keep it from raising.
import { assert, assertEquals } from "jsr:@std/assert@1";

const MIGRATION = new URL("../../../migrations/20270212000200_three_vouchers.sql", import.meta.url);
const PGTAP = new URL("../../../tests/database/three_vouchers.test.sql", import.meta.url);
const STATEMENT = /update public\.place_settings s\s+set voucher_1000 = true[\s\S]*?a\.charges_enabled\);/;
const flat = (sql: string) => sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();

Deno.test("the pgTAP test runs the migration's own Medium statement, word for word (MESITA-8092)", async () => {
  const migration = STATEMENT.exec(await Deno.readTextFile(MIGRATION))?.[0];
  const pgtap = STATEMENT.exec(await Deno.readTextFile(PGTAP))?.[0];
  assert(migration, "the statement is in the migration");
  assert(pgtap, "the statement is in the pgTAP test");
  assertEquals(flat(pgtap), flat(migration));
});

Deno.test("the Medium statement is filtered by each turn-on guard's own condition, so it cannot raise (MESITA-8092)", async () => {
  const statement = flat(STATEMENT.exec(await Deno.readTextFile(MIGRATION))?.[0] ?? "");
  for (
    const filter of [
      // Only where Small sells and Medium does not.
      "where s.voucher_200 and not s.voucher_1000",
      // Never a place Mesita switched off.
      "and not coalesce(s.admin_vouchers_off, false)",
      // place_payment_settings_loyalty_cards_guard: cashback_off, loyalty_cards_unsigned.
      "and not coalesce(s.loyalty_cards, false)",
      "c.commerce_account_id = internal.commerce_account_open_id(s.place_id) and c.ended_at is null",
      // place_payment_settings_stripe_guard: needs_stripe.
      "a.place_id = s.place_id and a.charges_enabled",
    ]
  ) assert(statement.includes(filter), filter);
  // It writes the one switch and nothing else.
  assertEquals(/set (.*?) where/.exec(statement)?.[1], "voucher_1000 = true");
});
