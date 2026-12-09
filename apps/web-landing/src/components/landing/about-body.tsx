import { Close } from "./close";
import { Footer } from "./footer";
import { Guests } from "./guests";
import { Hero } from "./hero";
import { Modules } from "./modules";
import { Offers } from "./offers";
import { Places } from "./places";
import { Pricing } from "./pricing";
import type { LandingLang } from "./words";

// ABOUT (MESITA-6431, MESITA-6435): today's landing, drawn in the guest web's
// centre column. The same sections as `/` (app/page.tsx) without its <Nav/>:
// the guest frame is the nav. The wrapper does NOT wear `.guest-web`, so the
// landing keeps its pink tokens. The footer's section links stay on this
// page (#guests …), never back to `/`, which becomes Home at J4.
//
// IN ONE LANGUAGE (MESITA-6456): `lang` is the visitor's (words.ts), and the
// wrapper says it, as <html lang> follows the request and a Portuguese
// visitor reads the English text.
export function AboutBody({ lang }: { lang: LandingLang }) {
  return (
    // The sections' two-column grids key off the viewport, not this column:
    // between 1024 and ~1300px the hero card is wider than the centre, so
    // the column clips it rather than slide it under the right column. The
    // tablet and narrow-desktop layout is J10's (MESITA-6442).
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
