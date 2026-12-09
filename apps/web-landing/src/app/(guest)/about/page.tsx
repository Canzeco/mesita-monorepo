import { titledMetadata } from "@/lib/request-language";
import {
  Close,
  Footer,
  Guests,
  Hero,
  Modules,
  Offers,
  Places,
  Pricing,
} from "@/components/landing";

// ABOUT (MESITA-6431, MESITA-6435): today's landing, drawn in the guest web's
// centre column. The same sections as `/` (app/page.tsx) without its <Nav/>:
// the guest frame is the nav. The wrapper does NOT wear `.guest-web`, so the
// landing keeps its pink tokens. The footer's section links stay on this
// page (#guests …), never back to `/`, which becomes Home at J4.

// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("about", {
  alternates: { canonical: "/about" },
});

export default function AboutPage() {
  return (
    // The sections' two-column grids key off the viewport, not this column:
    // between 1024 and ~1300px the hero card is wider than the centre, so
    // the column clips it rather than slide it under the right column. The
    // tablet and narrow-desktop layout is J10's (MESITA-6442).
    <div className="bg-background min-h-full flex-1 overflow-x-clip" data-guest-about>
      <Hero />
      <Guests />
      <Places />
      <Modules />
      <Offers />
      <Pricing />
      <Close />
      <Footer sectionsAt="/about" />
    </div>
  );
}
