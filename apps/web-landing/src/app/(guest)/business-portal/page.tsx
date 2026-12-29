import { BusinessPage } from "@/components/guest/business/BusinessPage";
import { titledMetadata } from "@/lib/request-language";

// MESITA BUSINESS (MESITA-6614): the guest web's "For business", the page a
// restaurant, café or bar reads (components/guest/business/BusinessPage.tsx), at /business-portal (MESITA-7297);
// next.config.ts sends /business and /about here with a 308. It reads the visitor's
// language (en, es-MX, the guest.business catalog keys), as its title
// does.

export { lightViewport as viewport } from "@/components/guest/chrome";

export const generateMetadata = titledMetadata("business", {
  alternates: { canonical: "/business-portal" },
});

export default function BusinessRoute() {
  return <BusinessPage />;
}
