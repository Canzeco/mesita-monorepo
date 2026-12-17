import { assertEquals } from "jsr:@std/assert@1";

import { moneyLabel } from "../core/money-label.ts";
import { devicePushes, type GuestDevice } from "./push.ts";
import { pickPushLocale, PUSH_LOCALES, PUSH_TEXT, pushLocaleOf, pushText, type PushTextKey } from "./push-text.ts";

Deno.test("the saved language wins, else the device's, else English", () => {
  assertEquals(pickPushLocale("es-MX", "en"), "es-MX");
  assertEquals(pickPushLocale(null, "es-MX"), "es-MX");
  assertEquals(pickPushLocale(null, null), "en");
  // Something that is not one of the two codes is no choice, a row with the
  // old pt-BR included.
  assertEquals(pickPushLocale("fr", "de"), "en");
  assertEquals(pickPushLocale(null, "pt-BR"), "en");
});

Deno.test("a phone's tag maps to a catalog by its base language", () => {
  assertEquals(pushLocaleOf("es-AR"), "es-MX");
  assertEquals(pushLocaleOf("pt_PT"), "en");
  assertEquals(pushLocaleOf("en-GB"), "en");
  assertEquals(pushLocaleOf("pt-BR"), "en");
  assertEquals(pushLocaleOf("fr-FR"), null);
  assertEquals(pushLocaleOf(42), null);
  assertEquals(pushLocaleOf("x".repeat(40)), null);
});

Deno.test("every language has every sentence, with the same slots", () => {
  const keys = Object.keys(PUSH_TEXT.en).sort();
  for (const locale of PUSH_LOCALES) {
    assertEquals(Object.keys(PUSH_TEXT[locale]).sort(), keys, locale);
    for (const key of keys as PushTextKey[]) {
      const slots = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
      assertEquals(slots(PUSH_TEXT[locale][key]), slots(PUSH_TEXT.en[key]), `${locale} ${key}`);
    }
  }
});

// Genesis Rule 4 (L6): an amount keeps its currency, in every language.
Deno.test("money: an amount in a push keeps MX$ or US$ in both languages", () => {
  const pesos = moneyLabel(115_000, "MXN");
  const dollars = moneyLabel(2_950, "USD");
  for (const locale of PUSH_LOCALES) {
    const bill = pushText(locale, "bill.paid", { amount: pesos });
    assertEquals(bill.includes("MX$1,150"), true, `${locale}: ${bill}`);
    const credit = pushText(locale, "credit.paid_with_bonus", { amount: dollars, bonus: moneyLabel(500, "USD") });
    assertEquals(credit.includes("US$29.50"), true, `${locale}: ${credit}`);
    assertEquals(credit.includes("US$5"), true, `${locale}: ${credit}`);
    // No bare dollar sign: every "$" follows its currency.
    assertEquals(/(^|[^A-Z])\$/.test(bill + credit), false, `${locale}: ${bill} ${credit}`);
  }
});

Deno.test("a missing amount stays a visible slot, never a guessed number", () => {
  assertEquals(pushText("es-MX", "bill.paid"), "{amount} pagados.");
});

Deno.test("two devices in different languages each get their own; the saved choice covers both", () => {
  const devices: GuestDevice[] = [
    { token: "ExponentPushToken[es]", locale: "es-MX" },
    { token: "ExponentPushToken[en]", locale: "en" },
    { token: "ExponentPushToken[old]", locale: null },
  ];
  const built: string[] = [];
  const message = (locale: string) => {
    built.push(locale);
    return { title: "A", body: locale, data: {} };
  };
  const bodies = (pushes: { message: { body: string } }[]) => pushes.map((push) => push.message.body);

  assertEquals(bodies(devicePushes(devices, { enabled: true, saved: null }, message)), ["es-MX", "en", "en"]);
  assertEquals(built, ["es-MX", "en"]);

  built.length = 0;
  assertEquals(bodies(devicePushes(devices, { enabled: true, saved: "es-MX" }, message)), ["es-MX", "es-MX", "es-MX"]);
  // One message per language, built once.
  assertEquals(built, ["es-MX"]);

  // The guest_language flag off: English for every device, as the app.
  assertEquals(bodies(devicePushes(devices, { enabled: false, saved: "es-MX" }, message)), ["en", "en", "en"]);
});
