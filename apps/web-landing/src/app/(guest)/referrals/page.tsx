import { ReferralsPage } from "@/components/guest/referrals/ReferralsPage";
import { titledMetadata } from "@/lib/request-language";

// REFERRALS (MESITA-7099, Pato 2026-12-15): its own page and menu item,
// between Add and Consumers (components/guest/referrals/ReferralsPage.tsx).

export const generateMetadata = titledMetadata("referrals", {
  alternates: { canonical: "/referrals" },
});

export default function ReferralsRoute() {
  return <ReferralsPage />;
}
