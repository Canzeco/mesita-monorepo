// Tests for scripts/stripe-fee-payer-probe.ts (MESITA-6699): the probe refuses
// any key but a test one before a network call, so it can never touch live money.
//
// Run: deno task test:rules   (CI: .github/workflows/rules.yml)

import { assertEquals } from "@std/assert";
import { PROBE_FIELDS, probeArgs, probeKey } from "./stripe-fee-payer-probe.ts";

Deno.test("the probe refuses a missing, live or restricted key and takes only sk_test_", () => {
  assertEquals("refuse" in probeKey(undefined), true);
  assertEquals("refuse" in probeKey("  "), true);
  assertEquals("refuse" in probeKey("sk_live_abc"), true);
  assertEquals("refuse" in probeKey("rk_test_abc"), true);
  assertEquals(probeKey(" sk_test_abc "), { key: "sk_test_abc" });
});

Deno.test("the probe takes no arguments", () => {
  assertEquals(probeArgs([]), null);
  assertEquals(typeof probeArgs(["--live"]), "string");
});

Deno.test("the probe asks for Mesita as fee payer on a Mexican account", () => {
  const f = Object.fromEntries(PROBE_FIELDS);
  assertEquals(f["country"], "MX");
  assertEquals(f["controller[fees][payer]"], "application");
  assertEquals(f["controller[losses][payments]"], "stripe");
});
