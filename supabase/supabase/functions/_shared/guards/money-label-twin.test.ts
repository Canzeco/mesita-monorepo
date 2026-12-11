// MESITA-5616 — an amount the server writes into a string is money a guest
// reads: a voucher's name on the card statement and the wallet sheet, a
// refusal that names a price. It must read exactly like the apps' screens,
// so the format has ONE source, packages/place-profile/src/lib/money.ts
// (moneyLabel, MESITA-5559), and a byte-identical copy here in
// _shared/core/money-label.ts, written by `deno task sync-shared` (the
// functions cannot import the package: each package is its own install
// root). Same pin as ticket-catalog-twin.test.ts.

import { assertEquals } from "jsr:@std/assert@1";
import { moneyLabel } from "../core/money-label.ts";
import { voucherName } from "../wallet/vouchers.ts";

Deno.test("twin: core/money-label.ts is byte-identical to packages/place-profile's lib/money.ts", async () => {
  const here = new URL("../core/money-label.ts", import.meta.url);
  const there = new URL("../../../../../packages/place-profile/src/lib/money.ts", import.meta.url);
  const [copy, source] = await Promise.all([Deno.readTextFile(here), Deno.readTextFile(there)]);
  assertEquals(
    copy,
    source,
    "_shared/core/money-label.ts differs from packages/place-profile/src/lib/money.ts: edit the package's file, then run `deno task sync-shared` from the repo root",
  );
});

Deno.test("the one money format under Deno: currency first, whole amounts without cents, cents only when there are some", () => {
  assertEquals(moneyLabel(115_000, "MXN"), "MX$1,150");
  assertEquals(moneyLabel(115_000, "usd"), "US$1,150");
  assertEquals(moneyLabel(17_050, "mxn"), "MX$170.50");
  assertEquals(moneyLabel(120_000, "MXN"), "MX$1,200");
  assertEquals(moneyLabel(-2_900, "USD"), "-US$29");
  assertEquals(moneyLabel(500, "CAD"), "CA$5");
});

Deno.test("a voucher's name carries its price in the one format, never \"$1,200.00MX\"", () => {
  assertEquals(voucherName("voucher_200", "mxn", 115_000), "MX$1,150 voucher");
  assertEquals(voucherName("voucher_1000", "usd", 115_000), "US$1,150 voucher");
  assertEquals(voucherName("voucher_200", "mxn", 17_050), "MX$170.50 voucher");
  assertEquals(voucherName("voucher_200", "mxn"), "MX$200 voucher");
  assertEquals(voucherName("voucher_welcome", "mxn"), "Welcome voucher");
});
