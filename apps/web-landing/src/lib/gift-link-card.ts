// A GIFT LINK'S CARD (Pato, 2026-11-18, MESITA-4363: "the image must be the
// actual gift card and place"; brought to mesita.ai by MESITA-6439): what the
// gift page /g/<token> puts in its link tags. Pure, so the page and the image
// say the same words. The card's words stay English: a chat app's crawler has
// no guest language. The page's own lines are catalog keys (guest.gift.*).

import type { Metadata } from "next";

/** How long the gift page waits for a gift link's preview
 *  (MESITA-4391). A chat app keeps a link's FIRST preview: at 1.5 s a cold
 *  read (1.3 s on Supabase plus the Vercel ↔ Oregon hop) lost the gift card
 *  to the plain Mesita card for good. A typical read is ~0.7 s; only a gift
 *  link waits. */
export const GIFT_PREVIEW_PAGE_TIMEOUT_MS = 5000;

/** Where the gift's card is drawn: a .jpg path under /og, outside the
 *  proxy's guest roots. ?v= is the design's version: chat apps keep an image by its address.
 *  A claimed gift's card has its own address (MESITA-4367), so no cache
 *  that kept the open card answers it. */
export function giftCardImagePath(token: string, claimed = false): string {
  return `/og/gift/${encodeURIComponent(token)}.jpg?v=1${claimed ? "&claimed=1" : ""}`;
}

/** "From Patricio on Mesita. Get the app to take it." A claimed gift (MESITA-4367):
 *  "From Patricio on Mesita. Someone already took it." */
export function giftDescription(senderName: string | null, claimed = false): string {
  return `From ${senderName ?? "a friend"} on Mesita. ${claimed ? "Someone already took it." : "Get the app to take it."}`;
}

/** "MX$100 of credit at Orinoco", or "Claimed: MX$100 of credit at
 *  Orinoco" once someone took it (MESITA-4367). */
export function giftLine(amount: string, placeName: string | null, claimed: boolean): string {
  const line = placeName ? `${amount} of credit at ${placeName}` : `${amount} of credit`;
  return claimed ? `Claimed: ${line}` : line;
}

/** The gift's title, description and card for a page's metadata. */
export function giftMetadata(
  gift: { line: string; token: string; senderName: string | null; claimed: boolean },
  parent: { openGraph: Metadata["openGraph"] | null; twitter: Metadata["twitter"] | null },
): Metadata {
  const description = giftDescription(gift.senderName, gift.claimed);
  const image = {
    url: giftCardImagePath(gift.token, gift.claimed),
    width: 1200,
    height: 630,
    alt: `${gift.line}. ${description}`,
  };
  return {
    title: gift.line,
    description,
    openGraph: { ...parent.openGraph, title: gift.line, description, images: [image] } as Metadata["openGraph"],
    twitter: {
      ...parent.twitter,
      card: "summary_large_image",
      title: gift.line,
      description,
      images: [image.url],
    } as Metadata["twitter"],
  };
}
