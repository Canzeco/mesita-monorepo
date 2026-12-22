import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { cardCodeUrl, checkCardCode, mintCardCode, placeCardUrl } from "./card-code.ts";

const M = "11111111-2222-4333-8444-555555555555";

Deno.test("card code: what we minted checks, and names its card and epoch", async () => {
  const code = await mintCardCode("s", M, 3);
  assertMatch(code, /^r1\.[0-9a-f-]{36}\.3\.[A-Za-z0-9_-]{43}$/);
  assertEquals(await checkCardCode("s", code), { membershipId: M, epoch: 3 });
  // The same card always carries the same code: a wallet pass never rotates.
  assertEquals(await mintCardCode("s", M, 3), code);
});

Deno.test("card code: another key, card, epoch or a touched MAC is no card", async () => {
  const code = await mintCardCode("s", M, 0);
  assertEquals(await checkCardCode("other", code), null);
  assertEquals(await checkCardCode("s", code.replace(M, "11111111-2222-4333-8444-555555555556")), null);
  assertEquals(await checkCardCode("s", code.replace(".0.", ".1.")), null);
  assertEquals(await checkCardCode("s", code.replace(".0.", ".00.")), null);
  assertEquals(await checkCardCode("s", code.slice(0, -1) + (code.endsWith("A") ? "B" : "A")), null);
  for (const junk of [null, 7, "", "r1", "x".repeat(500), {}]) assertEquals(await checkCardCode("s", junk), null);
});

Deno.test("card code: the QR opens Mesita Service, the printed QR the guest web by place id", () => {
  assertEquals(cardCodeUrl("r1.x", () => undefined), "https://service.mesita.ai/card/r1.x");
  assertEquals(cardCodeUrl("r1.x", (n) => n === "VISIT_WEB_URL" ? "https://t.example/" : undefined), "https://t.example/card/r1.x");
  assertEquals(placeCardUrl(M, () => undefined), `https://rewards.mesita.ai/${M}`);
});
