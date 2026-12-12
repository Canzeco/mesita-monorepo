// MESITA-6767: the guest's bid_ended push. The once-per-bid row is SQL's
// (bid_guest_push.test.sql); here, the words, the data a tap reads, and that
// a row that names no bid is never pushed.

import { assertEquals } from "jsr:@std/assert@1";

import { bidEndedMessage, bidEndedPushEvent } from "./bid-guest-push.ts";

const BID = "00000000-0000-4000-8000-0000000e6767";
const ROW = "00000000-0000-4000-8000-0000000c6767";
const GUEST = "00000000-0000-4000-8000-0000000a6767";

Deno.test("a declined card names the place; an expiry is Mesita's", () => {
  assertEquals(bidEndedMessage("failed", BID, "Probe"), {
    title: "Probe",
    body: "Your card was declined, so your bid is closed. Nothing was charged.",
    data: { kind: "bid_ended", bid_id: BID },
  });
  assertEquals(bidEndedMessage("expired", BID, "Probe", "pt-BR"), {
    title: "Mesita",
    body: "Nenhum lugar aceitou sua oferta. Nada foi cobrado.",
    data: { kind: "bid_ended", bid_id: BID },
  });
});

Deno.test("a row is a push only with its bid, its guest and a known outcome", () => {
  const event = bidEndedPushEvent({ notificationId: ROW, consumerId: GUEST, payload: { key: BID, bid_id: BID, outcome: "expired" } });
  assertEquals([event?.eventType, event?.subjectId], ["bid_guest", BID]);
  assertEquals(bidEndedPushEvent({ notificationId: ROW, consumerId: GUEST, payload: { outcome: "expired" } }), null);
  assertEquals(bidEndedPushEvent({ notificationId: ROW, consumerId: GUEST, payload: { bid_id: BID, outcome: "accepted" } }), null);
});
