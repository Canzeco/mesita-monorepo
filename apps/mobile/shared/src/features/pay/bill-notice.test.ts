import { billNotice, type BillNotices } from "./bill-notice";

const none: BillNotices = { lost: null, offline: null, away: null, checking: null, failed: null, changed: null, ending: null, info: null };

// Offline says "pay normally: nothing was used". After a card payment with no
// answer that line would ask for a second payment.
test("a payment with no answer speaks before the lost connection", () => {
  expect(billNotice({ ...none, lost: "Don't pay again yet", offline: "Pay normally" })?.text).toBe("Don't pay again yet");
  expect(billNotice(none)).toBeNull();
});
