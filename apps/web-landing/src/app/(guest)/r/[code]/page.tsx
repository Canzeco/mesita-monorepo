import type { Metadata, ResolvingMetadata } from "next";
import { redirect } from "next/navigation";
import { ReferralCodeView } from "@/components/referral/ReferralCodeView";
import { guestAppLink } from "@/lib/app-return";
import { guestTitle, requestLanguage } from "@/lib/request-language";
import { referralCodeOf } from "@/lib/referral-code";
import { referralCodeState, referralMetadata, referralPercent } from "@/lib/referral-link-card";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { safeDecode } from "@/lib/safe-decode";

// /r/<CODE>, A REFERRALS LINK (MESITA-6283): the address the phone's Me ›
// Referrals Share sends (apps/mobile features/settings/partners.ts
// referralLink). The web is browse-only: it shows the code with Copy code
// above the /app page, and mesita://r/<CODE> for a phone that has the app,
// which opens Add a place with the code typed. Anonymous: nothing is
// written, and the page itself reads nothing. Never indexed (robots.ts,
// next.config.ts). With GUEST_WEB off the proxy answers /r/* with the "Open
// Mesita" page first. Closed (MESITA-7215), the link goes on to Add: no page
// promises a discount the server would refuse.

type Props = { params: Promise<{ code: string }> };

// THE LINK'S CARD (MESITA-6906): a live code's link tags name the code and
// what it takes off, with its own image (/og/referral/<CODE>.jpg), in
// English, as a crawler reads them. A code that is unknown, ended or
// expired, or a string that could never be one, keeps the site's own card.
// The tab's title is in the request's language. Never in a search index.
export async function generateMetadata({ params }: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const plain: Metadata = {
    title: await guestTitle("referral"),
    robots: { index: false, follow: false },
    alternates: { canonical: null },
  };
  const code = referralCodeOf(safeDecode((await params).code));
  const percent = code ? referralPercent(await referralCodeState(code)) : null;
  if (!code || percent === null) return plain;
  const { openGraph, twitter } = await parent;
  return {
    ...referralMetadata(code, percent, {
      openGraph: openGraph as Metadata["openGraph"],
      twitter: twitter as Metadata["twitter"],
    }),
    ...((await requestLanguage()) === "en" ? {} : { title: plain.title }),
    robots: plain.robots,
    alternates: plain.alternates,
  };
}

export default async function ReferralPage({ params }: Props) {
  if (!REFERRALS_OPEN) redirect("/add");
  const code = referralCodeOf(safeDecode((await params).code));
  // A link with no code a person could type goes to the app's own page.
  if (!code) redirect("/consumer-app");
  return <ReferralCodeView code={code} appLink={guestAppLink(`/r/${code}`, new URLSearchParams())} />;
}
