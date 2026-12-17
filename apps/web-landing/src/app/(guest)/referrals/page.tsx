import { redirect } from "next/navigation";
import { ReferralsPage } from "@/components/guest/referrals/ReferralsPage";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { titledMetadata } from "@/lib/request-language";

// REFERRALS (MESITA-7099, Pato 2026-12-15): its own page and menu item,
// between Add and Consumers (components/guest/referrals/ReferralsPage.tsx).
// Closed (MESITA-7215), it goes on to Add.

export const generateMetadata = titledMetadata("referrals", {
  alternates: { canonical: "/referrals" },
});

export default function ReferralsRoute() {
  if (!REFERRALS_OPEN) redirect("/add");
  return <ReferralsPage />;
}
