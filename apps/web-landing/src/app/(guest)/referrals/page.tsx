import { ReferralsPage } from "@/components/guest/referrals/ReferralsPage";
import { titledMetadata } from "@/lib/request-language";

// REFERRALS (MESITA-6712, Pato 2026-12-11: "referrals actually make a full
// page, not just a modal"): the side menu's Referrals row opens this page
// (components/guest/referrals/ReferralsPage.tsx).

export const generateMetadata = titledMetadata("referrals", {
  alternates: { canonical: "/referrals" },
});

export default function ReferralsRoute() {
  return <ReferralsPage />;
}
