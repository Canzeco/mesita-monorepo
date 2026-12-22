import type { Metadata, ResolvingMetadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { GiftLinkView } from "@/components/gift/GiftLinkView";
import { guestAppLink } from "@/lib/app-return";
import { GIFT_PREVIEW_PAGE_TIMEOUT_MS, giftLine, giftMetadata } from "@/lib/gift-link-card";
import { getGiftPreview } from "@/lib/gift-preview";
import { giftView } from "@/lib/gift-view";
import { requestLanguage } from "@/lib/request-language";
import { safeDecode } from "@/lib/safe-decode";
import { say } from "@/i18n/say";
import { guestTexts } from "@/i18n/server-texts";
import { serverSupabase } from "@/lib/supabase/server";

// /g/<token>, A FRIEND'S GIFT LINK (MESITA-6439): the address the phone
// shares (apps/mobile features/wallet/api.ts giftLink). With GUEST_WEB on it
// is a read-only card in the guest frame; Take leads to /app, and the friend
// opens the link again after installing (no deferred deep link, Pato
// 2026-12-08). With the switch off the proxy (src/proxy.ts) answers /g/* with
// the old "Open Mesita" page before this route, and the (guest) layout would
// 404 anyway.
//
// The token is a secret: the read runs here, on the server, nothing logs it,
// no analytics event fires, and next.config.ts sends no-store and
// no-referrer for /g/*.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

// One read per request, shared by the metadata and the page.
const preview = cache((token: string) => getGiftPreview(serverSupabase(), token, GIFT_PREVIEW_PAGE_TIMEOUT_MS));

export async function generateMetadata({ params }: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const token = safeDecode((await params).token);
  const gift = await preview(token);
  const robots = { index: false, follow: false };
  const [lang] = await Promise.all([requestLanguage(), guestTexts()]);
  if (gift.kind !== "open" && gift.kind !== "claimed") return { title: say("guest.title.gift", undefined, lang), robots };
  const view = giftView(gift);
  const claimed = gift.kind === "claimed";
  const { openGraph, twitter } = await parent;
  return {
    ...giftMetadata(
      { line: giftLine(view.amountLabel ?? "", gift.placeName, claimed), token, senderName: gift.senderName, claimed },
      { openGraph: openGraph as Metadata["openGraph"], twitter: twitter as Metadata["twitter"] },
    ),
    // The tab in the request's language (MESITA-6456); the share card above
    // keeps its English line, as a crawler reads it.
    ...(lang === "en"
      ? {}
      : {
          title: gift.placeName && view.amountLabel
            ? say("guest.gift.cardLabel", { amount: view.amountLabel, place: gift.placeName }, lang)
            : say("guest.title.gift", undefined, lang),
        }),
    alternates: { canonical: null },
    robots,
  };
}

export default async function GiftLinkPage({ params }: Props) {
  const token = safeDecode((await params).token);
  const gift = await preview(token);
  // Payments hidden (MESITA-7700): a gift's page does not exist.
  if (gift.kind === "hidden") notFound();
  const shown = gift.kind === "open" || gift.kind === "claimed";
  return (
    <GiftLinkView
      view={giftView(gift)}
      placeName={shown ? gift.placeName : null}
      placePhoto={shown ? gift.placePhoto : null}
      senderName={shown ? gift.senderName : null}
      appLink={guestAppLink(`/g/${encodeURIComponent(token)}`, new URLSearchParams())}
    />
  );
}
