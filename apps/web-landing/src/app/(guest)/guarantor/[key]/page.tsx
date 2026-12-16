import type { Metadata } from "next";
import { GuarantorLinkView } from "@/components/guarantor/GuarantorLinkView";
import { guestAppLink } from "@/lib/app-return";
import { getGuarantorLink } from "@/lib/guarantor-link";
import { guestTitle } from "@/lib/request-language";
import { safeDecode } from "@/lib/safe-decode";
import { serverSupabase } from "@/lib/supabase/server";

// /guarantor/<key>, A GUARANTOR'S LINK (MESITA-7125): the address a place's
// owner makes in Commerce and sends themselves. The guest web acts on
// nothing, so this page shows who asks, for which place and the whole text,
// and the signature is the Mesita app's: Get the app, or mesita://guarantor/
// <key> for a phone that has it. The address is no universal link, so the
// text is always read here first. With GUEST_WEB off the proxy answers with
// the "Open Mesita" page before this route.
//
// The key is a secret, like a gift's: read on the server, logged nowhere, no
// link card, and next.config.ts sends no-store, no-referrer and noindex.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ key: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await guestTitle("guarantor"), robots: { index: false, follow: false }, alternates: { canonical: null } };
}

export default async function GuarantorLinkPage({ params }: Props) {
  const key = safeDecode((await params).key);
  return (
    <GuarantorLinkView
      link={await getGuarantorLink(serverSupabase(), key)}
      appLink={guestAppLink(`/guarantor/${encodeURIComponent(key)}`, new URLSearchParams())}
    />
  );
}
