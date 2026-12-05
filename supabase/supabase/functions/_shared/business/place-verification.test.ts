// Who runs a place (MESITA-3103): the phone proof and the access rule.
import { assertEquals } from "jsr:@std/assert@1";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { boundedText, callingCodeForCurrency, maskEmail, maskPhone, requestVerification, whatsAppE164, whatsAppUrl } from "./place-verification.ts";
import { isLiveManager } from "./place-access.ts";

Deno.test("the listing phone is masked before any proof", () => {
  assertEquals(maskPhone("+52 81 1234 5678"), "+52 ••• ••• 56 78");
  assertEquals(maskPhone("81 1234 5678"), "••• ••• 56 78");
  assertEquals(maskPhone(null), null);
});

Deno.test("a row grants the place only while live", () => {
  const now = Date.parse("2026-11-01T00:00:00Z");
  assertEquals(isLiveManager({ revoked_at: null, expires_at: "2027-11-01T00:00:00Z" }, now), true);
  assertEquals(isLiveManager({ revoked_at: null, expires_at: "2026-10-01T00:00:00Z" }, now), false);
  assertEquals(isLiveManager({ revoked_at: "2026-10-31T00:00:00Z", expires_at: "2027-11-01T00:00:00Z" }, now), false);
  // MESITA-3179: ownership never expires; the DB writes 'infinity' and only a revoke ends it.
  assertEquals(isLiveManager({ revoked_at: null, expires_at: "infinity" }, now), true);
  assertEquals(isLiveManager({ revoked_at: "2026-10-31T00:00:00Z", expires_at: "infinity" }, now), false);
  assertEquals(isLiveManager(null, now), false);
});

Deno.test("request text is trimmed and bounded", () => {
  assertEquals(boundedText("  Ana  ", 80), "Ana");
  assertEquals(boundedText("", 80), null);
  assertEquals(boundedText("x".repeat(81), 80), undefined);
  assertEquals(boundedText(4, 80), undefined);
});

// MESITA-3155: the owner's email a stranger sees on a claimed place.
Deno.test("the owner's email keeps only its first letter and its domain", () => {
  assertEquals(maskEmail("pato@canzeco.com"), "p•••@canzeco.com");
  assertEquals(maskEmail("  Ana.Lopez@gmail.com "), "A•••@gmail.com");
  assertEquals(maskEmail(null), null);
  assertEquals(maskEmail("@canzeco.com"), null);
  assertEquals(maskEmail("pato@"), null);
  assertEquals(maskEmail("not-an-email"), null);
});

// MESITA-5909: the WhatsApp number is stored in E.164 so the admin console's
// wa.me link opens the guest's chat and no one else's.
Deno.test("a local Mexican number becomes +52 and its wa.me link opens it", () => {
  const mx = callingCodeForCurrency("MXN");
  assertEquals(mx, "52");
  assertEquals(whatsAppE164("55 1234 5678", mx), "+525512345678");
  assertEquals(whatsAppE164("(81) 8378-2164", mx), "+528183782164");
  assertEquals(whatsAppUrl(whatsAppE164("55 1234 5678", mx)), "https://wa.me/525512345678");
});

Deno.test("a number keeps the country it was written with", () => {
  const mx = callingCodeForCurrency("MXN");
  assertEquals(whatsAppE164("+1 (415) 555-0100", mx), "+14155550100");
  assertEquals(whatsAppE164("0034 612 345 678", mx), "+34612345678");
  assertEquals(whatsAppE164("52 55 1234 5678", mx), "+525512345678");
  // Mexico's retired mobile 1 is not part of a WhatsApp number.
  assertEquals(whatsAppE164("+52 1 55 1234 5678", mx), "+525512345678");
  assertEquals(whatsAppE164("415 555 0100", callingCodeForCurrency("USD")), "+14155550100");
});

Deno.test("a number that cannot be read is refused, never guessed", () => {
  assertEquals(whatsAppE164("1234 5678", "52"), null);
  assertEquals(whatsAppE164("55 1234 5678", callingCodeForCurrency("EUR")), null);
  assertEquals(whatsAppE164("+52 55", "52"), null);
  assertEquals(whatsAppE164("", "52"), null);
  assertEquals(whatsAppE164(null, "52"), null);
  // A contact from before E.164 opens no chat.
  assertEquals(whatsAppUrl("55 1234 5678"), null);
  assertEquals(whatsAppUrl(null), null);
});

async function request(contact: string, currency: string): Promise<{ status: number; body: Record<string, unknown>; inserted: unknown[] }> {
  const inserted: unknown[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
      new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
    switch (url.pathname) {
      case "/rest/v1/places":
        return reply([{ id: "p1", state: "active", currency }]);
      case "/rest/v1/place_members":
        return reply([]);
      case "/rest/v1/place_verification_requests":
        if (req.method === "POST") {
          inserted.push(await req.json());
          return reply(null, 201);
        }
        if (req.method === "HEAD") return reply(null, 200, { "Content-Range": "*/0" });
        return reply([]);
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const admin = createClient("https://stub.supabase.co", "service-key", { auth: { persistSession: false } });
    const res = await requestVerification(admin, "u1", "p1", { name: "Ana", role: "Owner", contact });
    return { status: res.status, body: await res.json(), inserted };
  } finally {
    globalThis.fetch = realFetch;
  }
}

Deno.test("a request at a Mexican place stores the local number as +52", async () => {
  const { status, body, inserted } = await request("55 1234 5678", "MXN");
  assertEquals([status, body.outcome], [200, "pending"]);
  assertEquals((inserted[0] as { contact: string }).contact, "+525512345678");
});

Deno.test("a request whose number cannot be read is invalid_contact and nothing is stored", async () => {
  const { status, body, inserted } = await request("1234 5678", "MXN");
  assertEquals([status, body.code], [400, "invalid_contact"]);
  assertEquals(inserted.length, 0);
});
