import { afterAll, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { say } from "@/i18n/say";
import en from "@/i18n/locales/en.json";
import esMX from "@/i18n/locales/es-MX.json";
import ptBR from "@/i18n/locales/pt-BR.json";

// MONEY IN EVERY LANGUAGE (MESITA-5821): Pay and Tickets read in en, es-MX
// and pt-BR, and the amounts in their sentences are formatted before they
// go in (moneyLabel / money). A translation that drops a placeholder, or
// renames it, would print a bill without its amount or its currency; this
// fills every placeholder with a formatted amount and checks it comes back
// whole, MX$ or US$ included, in every language.

type Tree = { [k: string]: string | Tree };

function flat(tree: Tree, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else Object.assign(out, flat(v, key));
  }
  return out;
}

const CATALOGS = { en, "es-MX": esMX, "pt-BR": ptBR } as const;
const LANGS = Object.keys(CATALOGS) as (keyof typeof CATALOGS)[];

function section(lang: keyof typeof CATALOGS): Record<string, string> {
  const c = CATALOGS[lang] as unknown as Tree;
  return { ...flat(c.pay as Tree, "pay"), ...flat(c.tickets as Tree, "tickets") };
}

const holes = (s: string) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, "");

describe("Pay and Tickets keep every amount in three languages", () => {
  afterAll(() => void i18n.changeLanguage("en"));

  it("every translation keeps the English placeholders", () => {
    const english = section("en");
    for (const lang of ["es-MX", "pt-BR"] as const) {
      const other = section(lang);
      for (const [key, text] of Object.entries(english)) {
        // A plural form may differ by language; compare against any English form.
        const twin = other[key] ?? Object.entries(other).find(([k]) => base(k) === base(key))?.[1];
        expect(twin, `${lang} lacks ${key}`).toBeDefined();
        expect(new Set(holes(twin!)), `${lang} ${key}`).toEqual(new Set(holes(text)));
      }
    }
  });

  for (const amount of ["MX$12,345.00", "US$1,234.50"]) {
    it(`no sentence loses ${amount.slice(0, 3)} in any language`, async () => {
      const keys = [...new Set(Object.keys(section("en")).map(base))];
      for (const lang of LANGS) {
        await i18n.changeLanguage(lang);
        for (const key of keys) {
          const names = new Set(holes(section("en")[key] ?? section("en")[`${key}_other`] ?? ""));
          names.delete("count");
          if (names.size === 0) continue;
          const vars: Record<string, string | number> = { count: 2 };
          for (const n of names) vars[n] = amount;
          const out = say(key, vars);
          expect(out, `${lang} ${key}`).toContain(amount);
          expect(out, `${lang} ${key}`).not.toMatch(/\{\{/);
        }
      }
    });
  }
});
