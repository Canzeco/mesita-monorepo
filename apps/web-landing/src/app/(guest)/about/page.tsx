import { BusinessPage } from "@/components/guest/business/BusinessPage";
import { titledMetadata } from "@/lib/request-language";

// BUSINESS (MESITA-6567): the side menu's Business, the page for restaurants
// (components/guest/business/BusinessPage.tsx, Round 4 of the design canvas).
// It replaced the guest landing (AboutBody, MESITA-6431), which `/` still
// draws while the guest web is off. It reads the visitor's language (en,
// es-MX, pt-BR, the guest.business catalog keys, MESITA-6570), as its title
// does.

export const generateMetadata = titledMetadata("about", {
  alternates: { canonical: "/about" },
});

export default function AboutPage() {
  return <BusinessPage />;
}
