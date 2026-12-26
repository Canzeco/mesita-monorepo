// MESITA-5145: the Pay Bill offer's two events are allowed, and each names
// the place, the voucher and the bill (Admin counts distinct bill_id).
import { assertEquals } from "jsr:@std/assert@1";
import { ALLOWED_EVENTS, missingBillOfferField, storedPayload } from "./event-track.ts";

Deno.test("the Pay Bill offer's events are allowed and need place_id, voucher and bill_id", () => {
  assertEquals(ALLOWED_EVENTS.has("pay_bill_offer_shown"), true);
  assertEquals(ALLOWED_EVENTS.has("pay_bill_offer_dismissed"), true);
  const full = { place_id: "p", voucher: "voucher_1000", bill_id: "b" };
  assertEquals(missingBillOfferField("pay_bill_offer_shown", full), null);
  assertEquals(missingBillOfferField("pay_bill_offer_dismissed", { ...full, bill_id: undefined }), "bill_id");
  assertEquals(missingBillOfferField("pay_bill_offer_shown", { ...full, voucher: "" }), "voucher");
  assertEquals(missingBillOfferField("nav_tab_tap", {}), null);
});

Deno.test("ids are cut to 64 characters; a non-string id is null", () => {
  const p = storedPayload({ bill_id: "x".repeat(100), place_id: 7, other: 1 });
  assertEquals((p.bill_id as string).length, 64);
  assertEquals(p.place_id, null);
  assertEquals(p.other, 1);
  assertEquals(storedPayload(null), {});
});
