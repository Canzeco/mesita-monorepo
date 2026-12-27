// THE SYSTEM (MESITA-5148): i18next + react-i18next, the phone's own instance
// and its own catalog files.
//
// TWO CATALOGS (MESITA-5827): en and es-MX. The instance starts in
// English, the base and the fallback for a missing key. While the
// `guest_language` flag is on, the settings feature's useFollowLanguage
// (mounted once by the root layout) switches it to the guest's language
// (./language.ts): the saved choice, else the phone's, else English.

import i18n, { use as registerI18nextPlugin, init as initI18next } from "i18next";
import { initReactI18next } from "react-i18next";
import { APP_LANGUAGES } from "./language";
import { thisApp } from "../other-app";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import mini from "./locales/mini.json";

// WHAT MESITA MINI SAYS IN ITS OWN WORDS (MESITA-8079): Mini draws Mesita's
// screens, and names Mesita once, "Powered by Mesita". locales/mini.json holds
// the sentences it says differently, by the same keys, and they are written
// over the catalogs here, before anything reads them. So no screen asks which
// app it is to pick a sentence. A sentence that names who pays the guest (a
// refund, locked credit) keeps Mesita's name in Mini too.
type Tree = { [name: string]: string | Tree };
function say(tree: Tree, own: Record<string, string>): void {
  for (const [key, text] of Object.entries(own)) {
    const path = key.split(".");
    const name = path.pop() as string;
    let node = tree;
    for (const part of path) node = (node[part] ??= {}) as Tree;
    node[name] = text;
  }
}
if (thisApp === "mini") {
  say(en as Tree, mini.en);
  say(esMX as Tree, mini["es-MX"]);
}

if (!i18n.isInitialized) {
  // The named exports (not `i18n.use`/`i18n.init`, which eslint-plugin-import
  // misreads as the wrong import, and `use` alone trips react-hooks/rules-of-hooks
  // by name) register the plugin on, then initialize, this same default instance.
  registerI18nextPlugin(initReactI18next);
  void initI18next({
    resources: {
      en: { translation: en },
      "es-MX": { translation: esMX },
    },
    lng: "en",
    fallbackLng: "en",
    supportedLngs: [...APP_LANGUAGES],
    interpolation: { escapeValue: false },
  });
}

export default i18n;
