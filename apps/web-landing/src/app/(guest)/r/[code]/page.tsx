import { ReferralCodeView } from "@/components/referral/ReferralCodeView";
import { guestAppLink } from "@/lib/app-return";
import { titledMetadata } from "@/lib/request-language";
import { referralCodeOf } from "@/lib/referral-code";
import { safeDecode } from "@/lib/safe-decode";

// /r/<CODE>, A REFERRALS LINK (MESITA-6283): the address the phone's Me ›
// Referrals Share sends (apps/mobile features/settings/partners.ts
// referralLink). The web is browse-only: it shows the code with Copy code
// above the /app page, and mesita://r/<CODE> for a phone that has the app,
// which opens Add a place with the code typed. Anonymous: nothing is read,
// nothing is written. Never indexed (robots.ts, next.config.ts). With
// GUEST_WEB off the proxy answers /r/* with the "Open Mesita" page first.

// The title in the request's language; never in a search index.
export const generateMetadata = titledMetadata("referral", {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
});

type Props = { params: Promise<{ code: string }> };

export default async function ReferralPage({ params }: Props) {
  const code = referralCodeOf(safeDecode((await params).code));
  return <ReferralCodeView code={code} appLink={code ? guestAppLink(`/r/${code}`, new URLSearchParams()) : null} />;
}
