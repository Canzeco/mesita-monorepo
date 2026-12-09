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
import { headers } from "next/headers";
import { GuestShell } from "@/components/guest/GuestShell";
import { HomeScreen } from "@/components/guest/home/HomeScreen";
import { GuestLanguageProvider } from "@/i18n/GuestLanguageProvider";
import { acceptLanguage } from "@/i18n/language";
import { guestWebOn } from "@/lib/guest-web";

// Landing page — landing.mesita.ai. It says what 🦚 Main says, section by
// section, and nothing says Soon (MESITA-4994). The copy lives in
// `components/landing/solutions.ts`, `offers.tsx` and `pricing.tsx`.
//
//   1. <Nav />      Five anchors, Open Mesita, Claim your place (leads)
//   2. <Hero />     Main § 2, Mesita Summary
//   3. <Guests />   Main § 3, Consumer Solutions             (#guests)
//   4. <Places />   Main § 4, Restaurant Solutions           (#restaurants)
//   5. <Modules />  Main § 5, Restaurant Modules             (#modules)
//   6. <Offers />   Main § 7, Voucher Offers                 (#offers)
//   7. <Pricing />  Main § 8, what Mesita costs              (#pricing)
//   8. <Close />    One door per side, restaurants first
//   9. <Footer />

// WITH GUEST_WEB ON (MESITA-6436), `/` is the guest web's Home, Nearby,
// drawn in the guest frame as app/(guest)/layout.tsx draws its pages (`/`
// cannot sit in that group beside this page). Off, it is the landing below,
// unchanged and still static: the request is read only when the switch is on.
async function GuestHome() {
  const device = acceptLanguage((await headers()).get("accept-language"));
  return (
    <GuestLanguageProvider device={device}>
      <GuestShell>
        <HomeScreen lens="near" />
      </GuestShell>
    </GuestLanguageProvider>
  );
}

export default function Home() {
  if (guestWebOn()) return <GuestHome />;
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
