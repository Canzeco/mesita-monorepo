import {
  Close,
  Footer,
  Guests,
  Hero,
  Modules,
  Nav,
  Offers,
  Places,
  Pricing,
} from "@/components/landing";

// Landing page — landing.mesita.ai. It says what 🦚 Core says, section by
// section, and nothing says Soon (MESITA-4994). The copy lives in
// `components/landing/solutions.ts`, `offers.tsx` and `pricing.tsx`.
//
//   1. <Nav />      Five anchors, Open Mesita, Claim your place (leads)
//   2. <Hero />     Core § 1, Mesita Summary
//   3. <Guests />   Core § 2, Consumer Solutions             (#guests)
//   4. <Places />   Core § 3, Restaurant Solutions           (#restaurants)
//   5. <Modules />  Core § 6, Restaurant Modules             (#modules)
//   6. <Offers />   Core § 4, Credits Mechanisms               (#offers)
//   7. <Pricing />  Core § 5, Revenue Streams              (#pricing)
//   8. <Close />    One door per side, restaurants first
//   9. <Footer />

// WITH GUEST_WEB ON, src/proxy.ts rewrites `/` to Discover
// (app/(guest)/search) before this page, so it draws only the landing below
// (MESITA-6741 deleted the old Home that sat here).
export default function Home() {
  return (
    <div className="bg-background min-h-screen">
      <Nav />
      <main id="main" className="scroll-mt-16">
        <Hero />
        <Guests />
        <Places />
        <Modules />
        <Offers />
        <Pricing />
        <Close />
      </main>
      <Footer />
    </div>
  );
}
