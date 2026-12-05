// Business › Payments' request box (MESITA-5577): blocked_by names the step
// the request door would refuse on. Moved here from
// loyalty-cards-contract.test.ts (MESITA-5633): the rule is the page's.

import { assertEquals } from "jsr:@std/assert@1";
import { creditLineBlock } from "./payments-page.ts";

Deno.test("blocked_by: the first missing step, in the request's own order", () => {
  const ready = { canEdit: true, charging: true, contractSigned: true, supported: true, pending: false, fxError: null };
  assertEquals(creditLineBlock(ready), null);
  assertEquals(creditLineBlock({ ...ready, canEdit: false, charging: false, contractSigned: false }), "not_owner");
  assertEquals(creditLineBlock({ ...ready, charging: false, contractSigned: false }), "stripe_not_charging", "Stripe before the Credit Account");
  assertEquals(creditLineBlock({ ...ready, contractSigned: false, supported: false, pending: true, fxError: "fx_stale" }), "needs_contract", "the Credit Account before currency, pending and the rate");
  assertEquals(creditLineBlock({ ...ready, supported: false, pending: true }), "currency_unsupported");
  assertEquals(creditLineBlock({ ...ready, pending: true, fxError: "fx_stale" }), "pending_exists");
  assertEquals(creditLineBlock({ ...ready, fxError: "fx_stale" }), "fx_stale");
  assertEquals(creditLineBlock({ ...ready, supported: null, fxError: "fx_unavailable" }), "fx_unavailable", "no catalog read");
});
