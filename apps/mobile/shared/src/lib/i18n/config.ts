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
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";
import { ownWords, type Tree } from "./own-words";

/** This app's own sentences (./own-words.ts), written over the catalogs. */
function say(tree: Tree, own: Readonly<Record<string, string>>): void {
  for (const [key, text] of Object.entries(own)) {
    const path = key.split(".");
    const name = path.pop() as string;
    let node = tree;
    for (const part of path) node = (node[part] ??= {}) as Tree;
    node[name] = text;
  }
}
say(en as Tree, ownWords.en);
say(esMX as Tree, ownWords["es-MX"]);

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
