// The waiter page's three catalogs (MESITA-5845). The glossary check (deno
// task check-glossary) holds the keys and the English words; these hold what
// it cannot: a missing sentence reads in English, never as its key, and the
// red end screen names every stored reason in every language.
import { describe, expect, it } from "vitest";
import { VISIT_CANCEL_REASONS } from "@mesita/place-profile/lib/ticket-catalog";
import { entryMoney } from "@/components/BillEntry";
import { createWaiterI18n, WAITER_CATALOGS } from "./config";
import { acceptLanguageTags, browserLanguage } from "./languages";
import { reasonLabel, refusalText } from "./words";

describe("the waiter page's language", () => {
  it("follows the browser: Spanish, Portuguese, else English", () => {
    expect(browserLanguage(acceptLanguageTags("es-MX,es;q=0.9,en;q=0.8"))).toBe("es-MX");
    expect(browserLanguage(acceptLanguageTags("pt-BR,pt;q=0.9"))).toBe("pt-BR");
    expect(browserLanguage(acceptLanguageTags("fr-FR,de;q=0.9"))).toBe("en");
    expect(browserLanguage(acceptLanguageTags(null))).toBe("en");
  });

  it("reads a sentence a catalog lacks in English, never as its key", () => {
    const i18n = createWaiterI18n("es-MX");
    i18n.removeResourceBundle("es-MX", "translation");
    expect(i18n.t("guest.title")).toBe("Is this your guest?");
  });

  it("names every stored cancel reason in all three, as the staff label reads in English", () => {
    for (const [reason, english] of Object.entries(VISIT_CANCEL_REASONS)) {
      expect(reasonLabel(reason)).toBe(english);
      for (const lang of ["es-MX", "pt-BR"] as const) {
        expect(WAITER_CATALOGS[lang].reason).toHaveProperty(reason);
      }
    }
    expect(reasonLabel("not_a_reason")).toBeNull();
  });

  it("says a refusal in the waiter's language, and an unknown code in the server's words", () => {
    const t = createWaiterI18n("es-MX").t;
    expect(refusalText({ code: "checkout_limit", error: "x" }, t)).toBe(WAITER_CATALOGS["es-MX"].common.checkoutLimit);
    expect(refusalText({ code: "guest_busy", error: "x" }, t)).toBe(WAITER_CATALOGS["es-MX"].refusal.guest_busy);
    expect(refusalText({ code: "not_a_code", error: "Server words." }, t)).toBe("Server words.");
    for (const lang of ["es-MX", "pt-BR"] as const) {
      expect(Object.keys(WAITER_CATALOGS[lang].refusal).sort()).toEqual(Object.keys(WAITER_CATALOGS.en.refusal).sort());
    }
  });

  // MESITA-5938: the home and the payment proof explain themselves in the
  // waiter's language too.
  it("says the home and the proof in Spanish and Portuguese", () => {
    for (const lang of ["es-MX", "pt-BR"] as const) {
      for (const part of ["home", "proof"] as const) {
        const en: Record<string, string> = WAITER_CATALOGS.en[part];
        for (const [key, words] of Object.entries(WAITER_CATALOGS[lang][part] as Record<string, string>)) {
          expect(words, `${lang} ${part}.${key}`).not.toBe(en[key]);
        }
        expect(Object.keys(WAITER_CATALOGS[lang][part]).sort()).toEqual(Object.keys(en).sort());
      }
    }
  });

  it("keeps the one money format in every language", () => {
    for (const lang of ["es-MX", "pt-BR"] as const) {
      const money = entryMoney("mxn", 100_000, 15_000, createWaiterI18n(lang).t);
      expect(money?.line).toContain("MX$1,000");
      expect(money?.line).toContain("MX$1,150");
      expect(money?.chips).toEqual(["MX$100", "MX$150", "MX$200"]);
    }
  });
});
