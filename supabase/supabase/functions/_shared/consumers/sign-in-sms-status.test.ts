// MESITA-5855: only Twilio's signature lets a delivery status in (auth), and
// only the SID, status and error number come out of it (no phone number).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { deliveryStatus, messagingUpdates, twilioSignature, verifyEventUpdates, verifyTwilioRequest } from "./sign-in-sms-status.ts";

const TOKEN = "test-auth-token";
const URL_BASE = "https://example.supabase.co/functions/v1/webhook-twilio-sms-status";
const SM = "SMfedcba9876543210fedcba9876543210";
const VE = "VEfedcba9876543210fedcba9876543210";

async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.test("Twilio's documented signature example verifies", async () => {
  // twilio.com/docs/usage/security: the reference URL, params and token.
  const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
  const form = new URLSearchParams({
    CallSid: "CA1234567890ABCDE",
    Caller: "+12349013030",
    Digits: "1234",
    From: "+12349013030",
    To: "+18005551212",
  });
  assertEquals(await twilioSignature("12345", url, form), "0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
});

Deno.test("a signed Messaging status callback passes; a forged or altered one does not", async () => {
  const raw = new URLSearchParams({ MessageSid: SM, MessageStatus: "delivered", To: "+15005550006" }).toString();
  const sig = await twilioSignature(TOKEN, URL_BASE, new URLSearchParams(raw));
  assert(await verifyTwilioRequest(TOKEN, URL_BASE, sig, raw, true));
  assertEquals(await verifyTwilioRequest(TOKEN, URL_BASE, sig, raw.replace("delivered", "failed"), true), false);
  assertEquals(await verifyTwilioRequest("another-token", URL_BASE, sig, raw, true), false);
  assertEquals(await verifyTwilioRequest(TOKEN, URL_BASE, null, raw, true), false);
  assertEquals(await verifyTwilioRequest("", URL_BASE, sig, raw, true), false);
});

Deno.test("a signed Verify Events batch passes only with its own bodySHA256", async () => {
  const raw = JSON.stringify([
    { type: "com.twilio.accountsecurity.verify.message.delivered", data: { verification_sid: VE, message_status: "DELIVERED" } },
  ]);
  const url = `${URL_BASE}?bodySHA256=${await sha256Hex(raw)}`;
  const sig = await twilioSignature(TOKEN, url, null);
  assert(await verifyTwilioRequest(TOKEN, url, sig, raw, false));
  assertEquals(await verifyTwilioRequest(TOKEN, url, sig, raw.replace("DELIVERED", "FAILED"), false), false);
  // No body hash in the URL: refused even with a matching URL signature.
  assertEquals(await verifyTwilioRequest(TOKEN, URL_BASE, await twilioSignature(TOKEN, URL_BASE, null), raw, false), false);
});

Deno.test("a Messaging callback reads as one update, without the number", () => {
  const u = messagingUpdates(
    new URLSearchParams({ MessageSid: SM, MessageStatus: "undelivered", ErrorCode: "30007", To: "+15005550006" }),
  );
  assertEquals(u, [{ sid: SM, status: "undelivered", errorCode: "30007" }]);
  assert(!JSON.stringify(u).includes("5005550006"));
  assertEquals(messagingUpdates(new URLSearchParams({ MessageSid: SM, MessageStatus: "accepted" })), []);
  assertEquals(messagingUpdates(new URLSearchParams({ MessageSid: "nope", MessageStatus: "sent" })), []);
});

Deno.test("a Verify Events batch reads message status events only", () => {
  const u = verifyEventUpdates([
    {
      type: "com.twilio.accountsecurity.verify.message.failed",
      data: { verification_sid: VE, message_status: "FAILED", error_code: "30008", to: "+15005550006" },
    },
    {
      type: "com.twilio.accountsecurity.verify.message.sent",
      data: JSON.stringify({ verification_sid: VE, message_status: "SENT", error_code: "" }),
    },
    { type: "com.twilio.accountsecurity.verify.verification.approved", data: { verification_sid: VE } },
    { type: "com.twilio.accountsecurity.verify.message.read", data: { verification_sid: VE, message_status: "READ" } },
    null,
  ]);
  assertEquals(u, [
    { sid: VE, status: "failed", errorCode: "30008" },
    { sid: VE, status: "sent", errorCode: null },
  ]);
  assert(!JSON.stringify(u).includes("5005550006"));
});

Deno.test("statuses: Twilio's words map to the table's, others say nothing", () => {
  assertEquals(deliveryStatus("DELIVERED"), "delivered");
  assertEquals(deliveryStatus("sending"), "sending");
  assertEquals(deliveryStatus("accepted"), null);
  assertEquals(deliveryStatus("read"), null);
  assertEquals(deliveryStatus(undefined), null);
});
