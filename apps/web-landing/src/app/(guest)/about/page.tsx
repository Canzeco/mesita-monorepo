import type { Metadata } from "next";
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

export const metadata: Metadata = {
  title: "About",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <div className="bg-background min-h-full flex-1" data-guest-about>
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
