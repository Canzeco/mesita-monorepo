import { thisApp } from "../other-app";
import en from "./locales/wallet/en.json";
import esMX from "./locales/wallet/es-MX.json";

// WHAT MESITA WALLET SAYS IN ITS OWN WORDS (MESITA-8079, MESITA-8153): it draws
// Mesita's screens. locales/wallet/ holds the few sentences it says
// differently, by the catalogs' own keys: those that name the app itself, and
// those that speak of Discovery, which it does not have. A sentence about
// Mesita the company ("Mesita is checking this payment") is the same in both.
// config.ts writes them over the catalogs before anything reads them, and
// served-texts.ts takes those keys from the backend's `wallet` texts, never from
// Mesita's (MESITA-8178). So no screen asks
// which app it is to pick a sentence.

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
  thisApp === "wallet" ? { en: flat(en), "es-MX": flat(esMX) } : { en: {}, "es-MX": {} };
