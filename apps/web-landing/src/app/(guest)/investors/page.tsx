import { InvestorsPage } from "@/components/guest/investors/InvestorsPage";
import { titledMetadata } from "@/lib/request-language";

// /investors (MESITA-7543, Pato 2026-12-20: "add a third section called for
// investors, but only visible on web"): how Mesita works and earns. The wide
// top bar links it after For Businesses; the phone's bottom bar does not.

export const generateMetadata = titledMetadata("investors", {
  alternates: { canonical: "/investors" },
});

export default function InvestorsRoute() {
  return <InvestorsPage />;
}
