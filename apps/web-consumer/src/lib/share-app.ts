import { HEADLINE, VALUE_LINE } from "@/lib/value-line";

// SHARING THE APP: the app's share card and the Instagram inbox address, used
// by the share sheets and the link previews. No referral reward, no counter.
//
// THE APP LINK IS BARE: the production address (https://mesita.ai/), no
// referral code, no guest id, no tracking param. A place link is different: it
// carries the guest's opaque ?s= share code so a share's new guests can be
// counted (share-place.ts, MESITA-5060).

// INSTAGRAM HAS NO WEB LINK THAT PREFILLS A MESSAGE. The row copies the
// message and link, then the browser opens Instagram's inbox (the app, where
// it is installed) for the guest to paste into a chat.
export const INSTAGRAM_DM_URL = "https://www.instagram.com/direct/inbox/";

/**
 * THE MESITA SHARE CARD (MESITA-2639): one image, the standard link-preview
 * size (1200×630, 1.91:1). The app's og:image and twitter:image: what a
 * friend's chat unfurls the shared link into. Since MESITA-3761 it is the sign-in cover as a 1200×630 JPEG.
 */
export const SHARE_CARD = {
  // Drawn live since MESITA-4341 (Pato: "update this too"): the cover's
  // headline and value line on the terrace photo, never a city baked into a
  // JPEG again (it said "Every table in Monterrey" long after the cover
  // changed). /og/mesita.jpg; the proxy's matcher skips .jpg.
  // ?v= is the card's version (MESITA-4361): chat apps keep an image by
  // its address, so a new design gets a new one. Bump it with the design.
  src: "/og/mesita.jpg?v=4361",
  width: 1200,
  height: 630,
  alt: `Mesita — ${HEADLINE} ${VALUE_LINE} mesita.ai`,
} as const;
