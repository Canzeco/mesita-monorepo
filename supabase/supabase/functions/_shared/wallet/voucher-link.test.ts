// MESITA-8110 (auth): the key takes the credit, so its forms, its mask and
// the email that carries it are pinned.

import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { sendVoucherLinkEmails, voucherEmail } from "./voucher-link-email.ts";
import { hashBrowserKey, hashVoucherKey, isVoucherKey, maskEmail, newVoucherKey, openVoucherKey, voucherLinkUrl } from "./voucher-link.ts";

const SECRET = "service-key-for-tests";
const ID = "00000000-0000-4000-8000-000000008110";

Deno.test("a key: 32 random bytes, found by its hash, opened only with the secret", async () => {
  const a = await newVoucherKey(SECRET);
  const b = await newVoucherKey(SECRET);
  assert(isVoucherKey(a.key));
  assertNotEquals(a.key, b.key);
  assertEquals(a.hash, await hashVoucherKey(a.key, SECRET));
  assertEquals(await openVoucherKey(a.sealed, SECRET), a.key);
  assertEquals(await openVoucherKey(a.sealed, "another"), null);
  assert(!a.sealed.includes(a.key) && !a.hash.includes(a.key));
  // A browser's secret never stands in for a key.
  assertNotEquals(await hashBrowserKey(a.key, SECRET), a.hash);
});

Deno.test("an address is shown masked", () => {
  assertEquals(maskEmail("ana.lopez@gmail.com"), "a***@g***.com");
  assertEquals(maskEmail(null), null);
});

const MAIL = {
  place: "Tacos <b>Uno</b>",
  link: voucherLinkUrl("k".repeat(43)),
  kind: "credit" as const,
  currency: "mxn",
  priceCents: 20000,
  bonusCents: 1000,
  bonusAt: "2026-12-28T21:00:00Z",
  zone: "America/Mexico_City",
  nowMs: Date.parse("2026-12-28T18:00:00Z"),
};

Deno.test("the email: the link, what was paid, and the bonus counted from the payment; a place's name cannot add HTML", () => {
  for (const language of ["en", "es"] as const) {
    const m = voucherEmail({ ...MAIL, language });
    assert(m.text.includes("https://mesita.ai/v/") && m.html.includes("https://mesita.ai/v/"));
    assert(m.text.includes("MX$200") && m.text.includes("MX$10") && m.text.includes("15:00"), m.text);
    assert(!m.html.includes("<b>Uno</b>"));
  }
  // Refunded as money: never told it can be spent, and no bonus.
  const back = voucherEmail({ ...MAIL, language: "en", kind: "refund" });
  assert(back.text.includes("paid back as money") && !back.text.includes("MX$10"));
});

function due(over: Record<string, unknown> = {}) {
  return { purchase_id: ID, version: 2, email: "ana@example.com", language: "es", place_id: ID, place_name: "Uno", kind: "credit", currency: "mxn", livemode: false, price_left_cents: 20000, bonus_left_cents: 1000, bonus_at: MAIL.bonusAt, ...over };
}
const env = (k: string) => ({ EMAIL_API_KEY: "key", EMAIL_FROM: "Mesita <hola@example.com>" } as Record<string, string>)[k];

/** Runs `fn` with the console captured: neither the address nor the key may
 *  be in it. */
async function quiet<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const real = { error: console.error, log: console.log };
  const lines: string[] = [];
  console.error = console.log = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  try {
    return await fn();
  } finally {
    Object.assign(console, real);
    assert(!lines.some((l) => l.includes(key) || l.includes("ana@")), lines.join("\n"));
  }
}

Deno.test("sending: one email per address and version, then marked; a refusal is marked and never logs the address", async () => {
  const k = await newVoucherKey(SECRET);
  for (const [status, mark] of [[200, "sent"], [422, "error"]] as const) {
    const db = fakeAdmin({ table: () => ({ data: null }), rpc: (name) => ({ data: name === "voucher_link_email_take" ? [due({ key_sealed: k.sealed })] : null }) });
    const sent: Array<{ headers: Record<string, string>; body: { to: string[] | string; text: string } }> = [];
    const fetchFn = ((_url: string, init: RequestInit) => {
      sent.push({ headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return Promise.resolve(new Response(JSON.stringify({ id: "e1", message: "ana@example.com is not allowed" }), { status }));
    }) as unknown as typeof fetch;
    const r = await quiet(k.key, () => sendVoucherLinkEmails(db.client, { purchaseId: ID }, { env, fetchFn, secret: SECRET }));
    assertEquals(r, status === 200 ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 });
    assertEquals(sent[0].headers["Idempotency-Key"], `voucher-link:${ID}:2`);
    assert(sent[0].body.text.includes(voucherLinkUrl(k.key)));
    const marked = db.rpcs.find((c) => c.name === "voucher_link_email_mark")?.args;
    assertEquals([marked?.p_version, marked?.p_status], [2, mark]);
  }
});

Deno.test("no sender takes nothing from the queue; a seal that does not open sends nothing", async () => {
  const none = fakeAdmin();
  assertEquals(await sendVoucherLinkEmails(none.client, {}, { env: () => undefined, secret: SECRET }), { sent: 0, failed: 0 });
  assertEquals(none.rpcs, []);

  const db = fakeAdmin({ table: () => ({ data: null }), rpc: (name) => ({ data: name === "voucher_link_email_take" ? [due({ key_sealed: "broken" })] : null }) });
  const fetchFn = (() => { throw new Error("no email expected"); }) as unknown as typeof fetch;
  assertEquals(await quiet("broken", () => sendVoucherLinkEmails(db.client, {}, { env, fetchFn, secret: SECRET })), { sent: 0, failed: 1 });
});

Deno.test("this feature never says gift, regalo or /g/ to anyone", async () => {
  const root = new URL("../../", import.meta.url);
  const doors = ["quick-start", "quick-get", "quick-email-set", "link-get", "link-claim"].map((d) => `consumer-voucher-${d}/index.ts`);
  const files = ["quick-start", "quick-link", "quick-settle", "voucher-link", "voucher-link-email"].map((f) => `_shared/wallet/${f}.ts`);
  for (const f of [...doors, ...files]) {
    const src = (await Deno.readTextFile(new URL(f, root))).split("\n").filter((l) => !l.startsWith("import ")).join("\n");
    assertEquals(/gift|regalo|\/g\//i.test(src), false, f);
  }
});
