import i18n from "./config";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import ptBR from "./locales/pt-BR.json";

// MONEY IN EVERY LANGUAGE (MESITA-5833): a sentence that shows an amount
// gets it as a value (moneyLabel's "MX$1,000.00"), so a translation that
// drops or renames the value's {{hole}}, or loses a written MX$ or US$, shows
// a guest a price without its currency, or no price at all.

type Tree = { [key: string]: string | Tree };

function flat(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flat(value, path)) out.set(k, v);
  }
  return out;
}

/** A plural's English twin: es and pt may add _many where English has none. */
function englishOf(english: Map<string, string>, key: string): string | undefined {
  return english.get(key) ?? english.get(key.replace(/_(many|zero|two|few)$/, "_other"));
}

const holes = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
const currencies = (text: string) => (text.match(/MX\$|US\$/g) ?? []).sort();

const english = flat(en as Tree);
const translations = { "es-MX": flat(esMX as Tree), "pt-BR": flat(ptBR as Tree) };

describe.each(Object.entries(translations))("%s", (_lang, catalog) => {
  test("every value keeps English's {{holes}}: no amount loses its place", () => {
    const wrong: string[] = [];
    for (const [key, value] of catalog) {
      const base = englishOf(english, key);
      if (base !== undefined && holes(base).join() !== holes(value).join()) wrong.push(`${key}: ${holes(base)} vs ${holes(value)}`);
    }
    expect(wrong).toEqual([]);
  });

  test("a written MX$ or US$ stays in the translation", () => {
    const wrong: string[] = [];
    for (const [key, value] of catalog) {
      const base = englishOf(english, key);
      if (base !== undefined && currencies(base).join() !== currencies(value).join()) wrong.push(key);
    }
    expect(wrong).toEqual([]);
  });
});

test.each(["MX$1,000.00", "US$12.50"])("the amount %s reaches the sentence whole in every language", async (amount) => {
  for (const lang of ["en", "es-MX", "pt-BR"]) {
    await i18n.changeLanguage(lang);
    for (const key of ["pay.offer.heading", "pay.send.upTo", "pay.offer.bought", "me.delete.askBody", "pay.offer.payAmount"]) {
      expect(i18n.t(key, { price: amount, amount })).toContain(amount);
    }
  }
  await i18n.changeLanguage("en");
});
