// MESITA-4393: the flags that stop the reserve form from blocking or
// upselling a guest the server treats differently (money path).
import { assertEquals } from "jsr:@std/assert@1";
import { planFlags } from "./plan-flags.ts";

Deno.test("cap_lifted is true only with no cap; a stored retired switch lifts nothing (MESITA-6329, MESITA-7158)", () => {
  assertEquals(planFlags({}, 10, { unlimitedReservations: true })?.cap_lifted, false);
  assertEquals(planFlags({}, 0, {})?.cap_lifted, false);
  assertEquals(planFlags({}, null, {})?.cap_lifted, true);
});

Deno.test("cap_override is true only for an override the server enforces", () => {
  assertEquals(planFlags({ reservation_cap_override: null }, 10, {})?.cap_override, false);
  assertEquals(planFlags({ reservation_cap_override: 3 }, 10, {})?.cap_override, true);
  assertEquals(planFlags({ reservation_cap_override: 0 }, 10, {})?.cap_override, true);
  assertEquals(planFlags({ reservation_cap_override: -1 }, 10, {})?.cap_override, false);
  assertEquals(planFlags({ reservation_cap_override: 2.5 }, 10, {})?.cap_override, false);
  assertEquals(planFlags({ reservation_cap_override: "5" }, 10, {})?.cap_override, false);
});

Deno.test("test_call is on for a test number or the guest's phone, off in production", () => {
  assertEquals(planFlags({}, 10, { testCall: { enabled: true, target: "number" } })?.test_call, true);
  assertEquals(planFlags({}, 10, { testCall: { enabled: true, target: "guest" } })?.test_call, true);
  assertEquals(planFlags({}, 10, { testCall: { enabled: false, target: "number" } })?.test_call, false);
  assertEquals(planFlags({}, 10, { testCall: { enabled: "true" } })?.test_call, false);
  assertEquals(planFlags({}, 10, {})?.test_call, false);
  assertEquals(planFlags({}, 10, null)?.test_call, false);
});

Deno.test("a failed settings read yields no flags (the form fails open)", () => {
  assertEquals(planFlags({ reservation_cap_override: 3 }, 10, null, true), null);
});

Deno.test("create-reservation never reads the retired cap switch (MESITA-6329)", async () => {
  const create = (await Promise.all(
    ["./reservation-book.ts", "./reservation-book-input.ts", "./reservation-book-daily.ts", "./reservation-book-capped.ts"]
      .map((f) => Deno.readTextFile(new URL(f, import.meta.url))),
  )).join("\n");
  assertEquals(create.includes("unlimitedReservations"), false);
});
