import { thisApp } from "../other-app";
import en from "./locales/mini/en.json";
import esMX from "./locales/mini/es-MX.json";

// WHAT MESITA MINI SAYS IN ITS OWN WORDS (MESITA-8079): Mini draws Mesita's
// screens, and names Mesita once, "Powered by Mesita". locales/mini/ holds the
// sentences it says differently, by the catalogs' own keys. config.ts writes
// them over the catalogs before anything reads them, and served-texts.ts keeps
// the backend's text of those keys out, which is Mesita's sentence. So no
// screen asks which app it is to pick a sentence. A sentence that names who
// pays the guest (a refund, locked credit) keeps Mesita's name in Mini too.

export type Tree = { [name: string]: string | Tree };
type Words = Readonly<Record<string, string>>;

function flat(tree: Tree, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(tree)) {
    if (typeof value === "string") out[prefix + name] = value;
    else Object.assign(out, flat(value, `${prefix}${name}.`));
  }
  return out;
}

/** This app's own sentences, flat (`pay.payBill`), by language. */
export const ownWords: Readonly<Record<"en" | "es-MX", Words>> =
  thisApp === "mini" ? { en: flat(en), "es-MX": flat(esMX) } : { en: {}, "es-MX": {} };
