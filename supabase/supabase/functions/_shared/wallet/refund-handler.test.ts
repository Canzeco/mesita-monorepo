// MESITA-5558 (Genesis A6): no refunds on vouchers. Only Mesita staff refund
// a voucher purchase; the place's owner is refused and nothing is refunded.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { refuseOwnerPurchaseRefund } from "./refund-handler.ts";

Deno.test("an owner or an editor is refused a voucher purchase refund", async () => {
  for (const role of ["owner", "editor"] as const) {
    const res = refuseOwnerPurchaseRefund("purchase", role);
    assert(res, `${role} is refused`);
    assertEquals(res.status, 403);
    const body = await res.json();
    assertEquals(body.ok, false);
    assertEquals(body.code, "staff_only");
  }
});

Deno.test("Mesita staff still refund a voucher purchase", () => {
  assertEquals(refuseOwnerPurchaseRefund("purchase", "superadmin"), null);
});

Deno.test("a payment refund keeps its own rule for every role", () => {
  for (const role of ["owner", "editor", "superadmin"] as const) {
    assertEquals(refuseOwnerPurchaseRefund("payment", role), null);
  }
});

// The refusal is stateless and comes before the door reads a row, so two
// calls at once are refused alike: there is no state for them to race on.
Deno.test("business-payment-refund refuses the owner before the refund runs", async () => {
  const src = await Deno.readTextFile(new URL("../../business-payment-refund/index.ts", import.meta.url));
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  const gate = code.indexOf("refuseOwnerPurchaseRefund(kind, access.role)");
  const access = code.indexOf("requirePlaceAccess(");
  const refund = code.indexOf("handleRefund(");
  assert(gate > 0, "the door asks refuseOwnerPurchaseRefund with the caller's role");
  assert(access > 0 && access < gate, "the role comes from the server's access check");
  assert(refund > gate, "the refusal comes before handleRefund reads or refunds anything");
  // The door writes nothing of its own: the only money path is handleRefund.
  for (const w of [".insert(", ".update(", ".delete(", ".upsert(", ".rpc("]) {
    assertEquals(code.indexOf(w), -1, `the door has no ${w} of its own`);
  }
});
