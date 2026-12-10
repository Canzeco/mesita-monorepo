import { BusinessPage } from "@/components/guest/business/BusinessPage";
import { titledMetadata } from "@/lib/request-language";

// MESITA BUSINESS (MESITA-6614): the guest web's "For business", the page a
// restaurant, café or bar reads (components/guest/business/BusinessPage.tsx,
// the canvas's Business artboard). It was /about until MESITA-6614;
// next.config.ts sends /about here with a 308. It reads the visitor's
// language (en, es-MX, pt-BR, the guest.business catalog keys), as its title
// does.

export const generateMetadata = titledMetadata("business", {
  alternates: { canonical: "/business" },
});

export default function BusinessRoute() {
  return <BusinessPage />;
}
