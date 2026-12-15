import { Close } from "./close";
import { Footer } from "./footer";
import { Guests } from "./guests";
import { Hero } from "./hero";
import { Modules } from "./modules";
import { Offers } from "./offers";
import { Places } from "./places";
import { Pricing } from "./pricing";
import type { LandingLang } from "./words";

// ABOUT (MESITA-6431, MESITA-6435): the older landing's sections without its
// <Nav/>, in one language (`lang`, words.ts), the wrapper saying which. No
// page draws it since /about became a 308 to /business (MESITA-6614);
// retired-names.test.tsx renders it to check the Spanish words.
export function AboutBody({ lang }: { lang: LandingLang }) {
  return (
    <div
      lang={lang === "es" ? "es-MX" : "en"}
      className="bg-background min-h-full flex-1 overflow-x-clip"
      data-guest-about
    >
      <Hero lang={lang} />
      <Guests lang={lang} />
      <Places lang={lang} />
      <Modules lang={lang} />
      <Offers lang={lang} />
      <Pricing lang={lang} />
      <Close lang={lang} />
      <Footer sectionsAt="/about" lang={lang} />
    </div>
  );
}
