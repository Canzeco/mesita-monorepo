import { Platform } from "react-native";

import { BRAND, BRAND_BETA_TAG, BRAND_TYPE } from "@/generated/brand";
import { WEB_COLORS, WEB_RADII } from "@/design-tokens";

// Tokens, light only, named by meaning. The values began as the deleted web
// guest app's (MESITA-6289): the fields that were globals.css custom
// properties read WEB_COLORS (design-tokens.ts); the rest (map pins, status
// chips, tiers, and the like) are typed here, each oklch as its hex. The
// phone app is now the source of the guest look.
export const colors = {
  page: WEB_COLORS.page,
  paper: WEB_COLORS.paper,
  /** The bottom bar's ground: the web's bg-card/95. */
  bar: "rgba(255, 255, 255, 0.95)",
  fill: WEB_COLORS.fill,
  /** Loading placeholders (MESITA-5317): one step darker than the page, so a bone reads on white and on the grey ground. Still, never pulsing. */
  bone: WEB_COLORS.bone,
  /** Save and Share on Home's and the map's cards: the web's bg-border/60 over white (MESITA-5259). */
  cardButton: "#e9e9e9",
  /** The place screen's Credits row (MESITA-6380): the whole row in Mesita
   *  pink (brand-pink-text, white words at 4.77:1), the web's bg-[#e10069].
   *  It was a white amount box on a grey tile (MESITA-5284). */
  credits: "#e10069",

  ink: WEB_COLORS.foreground,
  /** The place screen's action tiles: dark grey, not black (MESITA-5157). */
  tile: "#3a3a3a",
  muted: WEB_COLORS.mutedForeground,
  border: WEB_COLORS.border,
  onInk: "#ffffff",

  reserve: WEB_COLORS.reserve,
  danger: WEB_COLORS.destructive,
  /** The web's bg-destructive/10: the red no-location box. */
  dangerSoft: "rgba(230, 0, 12, 0.1)",
  /** The Premier gold (the web's --premier): the Premier pill's fill. */
  premierGold: WEB_COLORS.premier,
  /** Ink and edge on the Premier gold chip (the web's --premier-foreground). */
  premierInk: WEB_COLORS.premierForeground,
  /** The map's box while the tiles load (the web's #cdeec4, MESITA-6357). */
  mapLoading: "#cdeec4",
  /** The handle's mark (MESITA-5296, 5341): a white ✓ on black verified,
   *  a white ? on dark grey not verified (Pato, MESITA-7256: the light grey
   *  read as off). */
  instagramVerified: "#000000",
  instagramNotVerified: "#5d5d5d",

  /** Share's channel marks (the deleted web guest app's channel-icons.tsx): only the mark
   *  carries the channel's own colour, the chip around it stays grey. */
  whatsappMark: "#25D366",
  messagesMark: "#34C759",
  instagramMarkStart: "#FEDA75",
  instagramMarkMid1: "#FA7E1E",
  instagramMarkMid2: "#D62976",
  instagramMarkEnd: "#4F5BD5",
  /** Between the pink and the blue on Me › Instagram's card (MESITA-7390). */
  instagramPurple: "#962FBF",

  /** Prepay and the pay screens are green (MESITA-5145); the Pay Bill tile
   *  is black since MESITA-6548 (see payBill). */
  prepay: "#00d66f",
  onPrepay: "#0a0a0a",
  /** A sold-out voucher card (MESITA-6429): the green at half strength, the
   *  words at full ink (the web's GREEN_FADED). */
  prepayFaded: "rgba(0, 214, 111, 0.5)",
  /** The voucher card's Bonus square, and its sold-out half (MESITA-6429). */
  voucherSquare: "#0a0a0a",
  voucherSquareFaded: "rgba(10, 10, 10, 0.5)",
  /** A locked voucher card's square (bg-foreground/20). */
  inkFifth: "rgba(23, 23, 23, 0.2)",
  /** Prepay bonus circles, darker as the percent rises (greens since MESITA-5145). */
  bonus60: "#008236",
  /** The bonus amount in ink, the web's Offers row and pay bar (#00A85A, MESITA-5333). */
  bonusInk: "#00A85A",
  bonus20: "#85edb6",
  bonusLow: "#d3f8e2",
  /** Pay percent boxes, darker as the percent rises. */
  pay10: "#85edb6",
  payLow: "#d3f8e2",
  /** Pay Bill's Your Credits box, the web's blue (bg-[#BFDBFE]); Accepts
   *  Credits Yes until MESITA-5179. */
  creditsYes: "#bfdbfe",
  /** Ink on that box, the web's text-blue-950 (MESITA-5179). */
  onCredits: "#172554",
  pay: "#00d66f",
  onPay: "#0a0a0a",
  /** Sky blue with ink type (MESITA-5177), the Welcome voucher; the Pay
   *  Bill tile was sky until MESITA-6548 made it black. */
  sky: "#38bdf8",
  onSky: "#0a0a0a",
  /** Welcome's box on the Offers page only (MESITA-5291). */
  turquoise: "#2dd4bf",
  onTurquoise: "#0a0a0a",
  /** PAY BILL IS BLACK (Pato, 2026-12-09, MESITA-6548: "make pay black"):
   *  the tile and the Pay button on a place row, white words on it and a
   *  white circle behind the tile's QR. Sky blue (#38bdf8) before. */
  payBill: "#0a0a0a",
  onPayBill: "#ffffff",
  /** BID CREDITS IS BLUE EVERYWHERE (Pato, 2026-12-09, MESITA-6543; yellow
   *  is Premier's): the Pay tile, Send bid, the live bid's card and the
   *  Pick places pins (Tailwind's blue-600 under white words, 5.2:1). */
  bid: "#2563eb",
  onBid: "#ffffff",
  /** The blue's soft ground (blue-50) and its words on it (blue-800). */
  bidSoft: "#eff6ff",
  bidSoftInk: "#1e40af",
  /** THE PAY CANVAS (MESITA-6779): the one-place credit card's flat pink and
   *  its small word; the pending-bonus pill on a My Credits row; the line
   *  under Buy Credits on green; the soft line on blue, also the soft-blue
   *  pill's ground, and the words on that pill; the white washes over blue
   *  and over black; a radio ring at rest; a voucher that is not sold. */
  creditCard: "#c0265e",
  creditCardSoft: "#fbe3ec",
  bonusPill: "#e6f9ef",
  bonusPillInk: "#0b6b3a",
  onPrepaySoft: "#0b3d22",
  onBidSoft: "#dce7ff",
  // Pay's light money tiles (Pato, MESITA-6971, "C06" on the colour canvas):
  // mint Buy Credits and sky Bid Credits, dark words in the same hue.
  prepayWash: "#BDEFD2",
  prepayInk: "#0F4D2C",
  prepayInkSoft: "#1F6B42",
  bidWash: "#C7DBFF",
  bidInk: "#1E3A8A",
  bidInkSoft: "#2C4A9A",
  // Gift Credits (MESITA-7151): lilac, the same light family.
  giftWash: "#E2D4FB",
  giftInk: "#43217A",
  giftInkSoft: "#5B3A94",
  bidDeep: "#1d4ed8",
  /** Pay tab K7 (MESITA-6983): the rose Pay Bill tile and its line. */
  billWash: "#F9C9DA",
  billInkSoft: "#7A3550",
  onBidWash: "rgba(255, 255, 255, 0.17)",
  onBidRest: "rgba(255, 255, 255, 0.45)",
  onInkWash: "rgba(255, 255, 255, 0.16)",
  ringRest: "#c9c9c9",
  offInk: "#767676",
  /** Home's photo: the black box Prepay and Pay sit in (MESITA-5125), and
   *  the Premier pill's edge and seal. */
  offerBox: "#141414",
  /** Me's identity card (MESITA-6332, Pato picked "Ink card"): the VIP
   *  black, and the empty photo one step lighter so the initial has a ground. */
  meHero: "#141414",
  meHeroAvatar: "#2a2a2a",
  /** Me's Referrals card (MESITA-6520): Mesita pink-600 under white words
   *  (4.8:1), its small lines pink-100. */
  meReferrals: "#e10069",
  meReferralsSoft: "#ffe4ec",
  /** The Business menu's "Mesita" pill (MESITA-6536): the same pink-600 as
   *  Me's Referrals card, white words at 4.8:1. */
  menuMesita: "#e10069",
  /** Search's card: white at 95% (the web's bg-card/95; its blur is not drawn). */
  paperGlass: "rgba(255, 255, 255, 0.95)",
  // The Search bar and its chips over the map: white, a little see-through so the map shows (MESITA-6960).
  mapGlass: "rgba(255, 255, 255, 0.72)",
  // The Add a place card: white, a little see-through over the map; on Home
  // it reads white (MESITA-6967: "kinda white transparent, dark text").
  addGlass: "rgba(255, 255, 255, 0.88)",
  /** The web's bg-border/60: Search's grey Save and Share. */
  buttonGrey: "rgba(219, 219, 219, 0.6)",
  /** The selected Search card's inner ring (ring-primary/30). */
  inkRing: "rgba(23, 23, 23, 0.3)",
  /** Ink at 10%: the Offers page's grey "Select an offer" button and a
   *  locked or sold-out row's pill (bg-foreground/10, MESITA-6373). */
  inkTenth: "rgba(23, 23, 23, 0.1)",
  /** Green-50: How Prepay works' scene panels (MESITA-6373). */
  greenTint: "#f0fdf4",
  /** The hairline under Search's band (border-fact-price/30). */
  priceLine: "rgba(0, 130, 54, 0.3)",
  /** Paper at 70% on ink (the Add card's second line). */
  onInkSoft: "rgba(255, 255, 255, 0.7)",
  /** The hairline between two black cells (Search's band, MESITA-5141). */
  onInkLine: "rgba(255, 255, 255, 0.25)",
  /** The percent's small black box on an offer (MESITA-5128). */
  percentBox: "#0a0a0a",
  /** Ink on the Premier gold (the web's text-neutral-950). */
  onPremier: "#0a0a0a",
  /** The temporary score label's ground (black at 70%). */
  scoreScrim: "rgba(0, 0, 0, 0.7)",

  /** Create a place (MESITA-6827), the web's /create: the faint Mesita pink
   *  page, and its three reasons' tiles, each a soft ground under its ink
   *  (Built by AI violet, Seen by everyone blue, The owner green). */
  createPage: "#fdf5f8",
  createAi: "#f3f0ff",
  createAiInk: "#5b3fd6",
  createSeen: "#e8f0ff",
  createSeenInk: "#2f5fb3",
  createClaim: "#e6f9ef",
  createClaimInk: "#0f8a4b",

  /** A place card's facts. Open wears the price's green. */
  price: WEB_COLORS.factPrice,
  closed: WEB_COLORS.factClosed,
  distance: WEB_COLORS.factDistance,
  star: WEB_COLORS.factStar,
  /** The seal after a place name. Premier is red; an ad slot is blue. */
  premier: "#f4212e",
  ad: "#1d9bf0",
  /** Google's four-colour G, its own colours (the web's BrandLogos). */
  googleYellow: "#fbbc05",
  googleRed: "#ea4335",
  googleGreen: "#34a853",
  googleBlue: "#4285f4",
  // The card networks' own marks (card-mark.tsx, MESITA-7134).
  /** Google Calendar's and Outlook's own icon colours (calendar-mark.tsx). */
  googleCalendarInk: "#1a73e8",
  googleBlueDeep: "#1967d2",
  googleGreenDeep: "#188038",
  outlookFront: "#0078d4",
  outlookBlue: "#28a8ea",
  outlookSky: "#50d9ff",
  outlookDeep: "#0364b8",
  outlookNight: "#14447d",
  visa: "#1434cb",
  mastercardRed: "#eb001b",
  mastercardYellow: "#f79e1b",
  mastercardOrange: "#ff5f00",
  amex: "#006fcf",

  /** Sign-up's one action colour (MESITA-6333, Pato: "not black and green
   *  but the actual color of mesita"): Mesita pink-600 (assets/brand/brand.json
   *  color.pink.600), the brand's deeper step, so white words on it pass AA
   *  (4.8:1; the logo pink #fb2b7b is 3.7:1). The cover's phone button and
   *  onboarding's ground. */
  signUp: "#e10069",
  photo: "#000000",
  onPhoto: "#ffffff",
  onPhotoSoft: "rgba(255, 255, 255, 0.8)",
  onPhotoFaint: "rgba(255, 255, 255, 0.5)",
  onPhotoFill: "rgba(255, 255, 255, 0.15)",
  /** The outlined pill of Apple and Google (the web's border-white/25). */
  onPhotoBorder: "rgba(255, 255, 255, 0.25)",
  /** Onboarding's four steps (MESITA-5299) on Mesita pink since MESITA-6333:
   *  the underline (white/60), the placeholder (white/55, readable on pink),
   *  the badge and letter squares (white/15) and the error box (black/20,
   *  since red is invisible on pink). */
  onboard: "#e10069",
  onPhotoLine: "rgba(255, 255, 255, 0.6)",
  onPhotoPlaceholder: "rgba(255, 255, 255, 0.55)",
  onPhotoTint: "rgba(255, 255, 255, 0.15)",
  onboardError: "rgba(0, 0, 0, 0.2)",

  /** The spinner's track on an ink button (the web's white at 40%). */
  onInkTrack: "rgba(255, 255, 255, 0.4)",

  /** Behind a window. */
  dim: "rgba(0, 0, 0, 0.45)",
  /** THE BUSINESS KIT (docs/mobile-app/business-side.md, MESITA-6350), the web console's tokens:
   *  its near-black and what sits on it, which the one guest Switch still
   *  wears (the Business side's own action is wine: businessColors below);
   *  Stripe's purple on the Card badge and Stripe buttons; a
   *  live row's tint (--primary 10% on the card); a voucher badge's ground
   *  (--action-buy-credits at 15%). */
  business: "#1d1012",
  onBusiness: "#faf6f6",
  /** An off switch (foreground/25). */
  switchOff: "rgba(23, 23, 23, 0.25)",
  stripe: "#635bff",
  stripeSoft: "rgba(99, 91, 255, 0.1)",
  freshRow: "rgba(251, 43, 123, 0.1)",
  voucherSoft: "rgba(0, 214, 111, 0.15)",
  /** The Business side menu's scrim (the web's bg-black/40, MESITA-6327). */
  menuScrim: "rgba(0, 0, 0, 0.4)",
  /** A photo counter sitting on the picture. */
  scrim: "rgba(0, 0, 0, 0.55)",
  /** Me › Plan's photo boxes (MESITA-6959): the white wash over Mesita
   *  Free's grey photo, and the two shades under Mesita One's words. */
  photoWash: "rgba(255, 255, 255, 0.84)",
  photoShade: "rgba(0, 0, 0, 0.25)",
  photoShadeLow: "rgba(0, 0, 0, 0.4)",
  /** An icon's soft ground, ink at ten percent. */
  inkSoft: "rgba(23, 23, 23, 0.1)",

  /** A face with no photo: the sex's colour, age in white. */
  faceFemale: "#db2777",
  faceMale: "#2563eb",
  faceOther: "#000000",
  /** The one no-photo face (the web's DefaultAvatar, MESITA-2620/2624): a
   *  grey disc, a white head and shoulders, a hairline ring. */
  noPhotoField: "#dbdbdb",
  noPhotoFigure: "#ffffff",
  noPhotoRing: "#c7c7c7",
  /** A liker's initials disc (MESITA-5717, the web's bg-muted). */
  initialsDisc: WEB_COLORS.muted,

  /** The mark, and nothing else. */
  brand: BRAND.pink,
  /** The Location page's lens pill (MESITA-6940): which lenses a choice
   *  gives, pink words on a pink wash. */
  lensPill: "#fff0f6",
  lensPillInk: "#c2005a",
  /** The Loyalty Card's gradient (the web's --brand-pink-500/-800, a bank
   *  card, MESITA-4353): brand pink to a deep wine pink. */
  cardGradientStart: BRAND.pink,
  cardGradientEnd: "#940543",
  /** The packed Gift Card (the web's GiftCardFace, MESITA-4333/4371): a
   *  quiet wine face and a champagne-gold ribbon, not bright red/amber. */
  giftWineStart: "#7f1d2d",
  giftWineEnd: "#4a0e1a",
  giftRibbonStart: "#efdcb0",
  giftRibbonEnd: "#c9a66b",
  giftBow: "#e3c48a",
  giftBowStroke: "#a8854f",
  /** Mesita One's band and perk words (the deleted web guest app's ProOffer, MESITA-4385):
   *  the one coloured product on Me. */
  mesitaOne: BRAND.pink,

  /** The ticket's last minute (the web's WAIT, text-amber-700, MESITA-5236). */
  wait: "#bb4d00",
  /** Credits a released hold gave back (the web's text-green-700). */
  good: "#008236",
  /** Referrals › Explanation (MESITA-6510): the big percent in Mesita pink-600, and
   *  the example's "You earn" band, pink-50 under pink-700/-800 words
   *  (assets/brand/brand.json color.pink). */
  referralsAccent: "#e10069",
  referralsBand: "#fef2f4",
  referralsBandInk: "#940543",
  referralsBandFigure: "#bb0056",
  /** Payments › How it works (MESITA-6668): the plum card, brand-pink-950
   *  (assets/brand/brand.json color.pink), white words. */
  howPlum: "#47071f",
  onHowPlum: "#ffffff",
  onHowPlumSoft: "rgba(255, 255, 255, 0.85)",
  howTileMuted: "#5f5557",

  /** A ticket's ONE status box (MESITA-5279), the web's lib/ticket-status.ts:
   *  the ticket catalog's five colours (MESITA-5580): green it worked, amber
   *  waiting, blue under way, grey over (fill + muted), red it did not go
   *  through. */
  statusGreen: "#dcfce7",
  statusGreenInk: "#016630",
  statusAmber: "#fef3c6",
  statusAmberInk: "#7b3306",
  statusBlue: "#dbeafe",
  statusBlueInk: "#193cb8",
  statusRed: "#ffe2e2",
  statusRedInk: "#9f0712",
  statusGreyInk: "#3d3d3d",

  /** Pay's test-mode strip (the web's amber banner). */
  testBanner: "#fde68a",
  testBannerInk: "#451a03",

  /** Search map, three colours at most (Pato, MESITA-7136): black places, red for one that is Premier or sells credits, blue for you. The selected pin keeps its colour and grows. */
  mapPin: "#111111",
  mapOffer: WEB_COLORS.reserve,
  mapYou: "#007aff",
  mapWait: "#cdeec4",
  mapLand: "#f8f8f7",
  mapWater: "#b9dcf5",
  mapWaterInk: "#5d87a8",
  mapPoi: "#f1f1ef",
  mapCover: "#e2f2da",
  mapRoadEdge: "#e4e4e2",
  mapHighwayEdge: "#d9d9d6",
  mapLabel: "#9a9a9a",
  mapArea: "#7a7a7a",
  /** The search ring's whisper of white. */
  mapRing: "rgba(255,255,255,0.06)",
  /** Search's pin names: the selected one, then the rest (the web's #1a1a1a, #3f3f3f). */
  mapLabelOn: "#1a1a1a",
  mapLabelOff: "#3f3f3f",

  /** The place screen's selected tab (tabs.tsx): the web's Tailwind v4
   *  blue-600, both the label and the 3px underline (MESITA-5111,
   *  MESITA-6373; v3's #2563eb before). */
  tabActive: "#155dfc",
  /** Instagram's and Facebook's brand-coloured tile on the place screen's
   *  stat row (BrandLogos.tsx); Google draws its own four colours already
   *  (the "google" icon's tones) (MESITA-5111). */
  instagramMark: "#c13584",
  facebookMark: "#1877f2",
  /** The Contact page's tiles (MESITA-7404): a phone call's green, the
   *  website's blue, and the fifth colour of Google Maps' pin. */
  callTile: "#34c759",
  websiteTile: "#0a84ff",
  mapsPinBlue: "#1a73e8",

  /** THE WEB PLACE SCREEN'S OWN MARKS (MESITA-6346, packages/place-profile):
   *  Tailwind v4's steps as the web draws them. Instagram's stat tile is the
   *  web's from-purple-600 via-pink-500 to-orange-400 gradient. */
  instagramTileStart: "#9810fa",
  instagramTileMid: "#f6339a",
  instagramTileEnd: "#ff8904",
  /** The zone pin (red-500). */
  zone: "#fb2c36",
  /** Hours' Now when open, and Links' Phone mark (emerald-600). */
  emerald: "#009966",
  /** The place screen's facts, the web's profile-summary.tsx and
   *  location-hours.tsx: text-green-600 (price, open), text-red-600 (closed),
   *  amber-400 (the rating's star). A place card's facts keep price, open,
   *  closed and star (MESITA-6387). */
  placeGreen: "#00a63e",
  placeRed: "#e7000b",
  placeStar: "#ffb900",
  /** Links' marks, each the brand's (place-detail-links.ts). */
  website: "#0084d1",
  instagramLink: "#e4405f",
  facebookLink: "#0866ff",
  openTable: "#da3743",
  uberEats: "#06c167",
  /** Ask Uber's badge: black ground, white letters. */
  uberBadge: "#000000",
  /** The photo counter (bg-black/60) and the pill dots off (white/60). */
  counterScrim: "rgba(0, 0, 0, 0.6)",
  dotOff: "rgba(255, 255, 255, 0.6)",
  /** A review's stars: Google's yellow earned, muted/25 the rest. */
  starOn: "#fbbc04",
  starOff: "rgba(93, 93, 93, 0.25)",
  /** Popular times' bars (foreground/80) and its idle day chips (muted/60). */
  popularBar: "rgba(23, 23, 23, 0.8)",
  fillSoft: "rgba(239, 239, 239, 0.6)",

  /** The main action's fill: ink here, wine on the Business side (businessColors). */
  action: WEB_COLORS.foreground,
  /** THE BUSINESS CANVAS (MESITA-6782, the web console's globals.css from
   *  MESITA-6781): wine, its soft ground, the header band's small line, its
   *  wash, edge and destructive word; a card's row line; a live bid's clock
   *  track; the ink menu's open row, card, pill, edges and soft words. */
  wine: "#940543",
  /** The setup step that asks for something now. */
  wineWash: "#fcf5f8",
  wineSoft: "#f6e9ee",
  onWineSoft: "#f6dce7",
  onWineWash: "rgba(255, 255, 255, 0.16)",
  onWineDanger: "#ffd9d2",
  hairline: "#eee7e4",
  clockTrack: "#eee3df",
  menuGround: "#141414",
  menuRow: "#333333",
  menuCard: "#222222",
  menuPill: "#3d3d3d",
  menuLine: "#4a4a4a",
  onMenuSoft: "rgba(255, 255, 255, 0.85)",
} as const;

export type Palette = { readonly [K in keyof typeof colors]: string };

/** THE BUSINESS SIDE'S COLOURS (MESITA-6782): the guest app's, with the web
 *  console's paper, warm greys, ink and wine over them. Business files import
 *  this as `colors`; the shared components read it from `usePalette()`
 *  (components/palette.tsx), so a guest screen never changes. */
export const businessColors: Palette = {
  ...colors,
  page: "#f7f3f1",
  fill: "#f3edea",
  fillSoft: "#faf8f7",
  bone: "#eae2df",
  ink: "#141414",
  muted: "#5e5754",
  border: "#e4dcd9",
  action: colors.wine,
  business: colors.wine,
  onBusiness: "#ffffff",
  freshRow: colors.wineSoft,
};

/** The same, inside the wine header band (the web's `.business-header`): an
 *  outlined pill there is a white line and white words on the wine. */
export const bandColors: Palette = {
  ...businessColors,
  page: colors.wine,
  paper: "transparent",
  fill: colors.onWineWash,
  ink: "#ffffff",
  muted: colors.onWineSoft,
  border: "#ffffff",
  danger: colors.onWineDanger,
};

/** The place screen's five action tiles and the Reserve/Offers/Credits
 *  rows: the web's h-13 (52px) (ProfileActions.tsx; MESITA-5111). */
export const tileHeight = 52;

/** The generated VOUCHER_TONE's web classes as fills: a voucher's colour is
 *  read from there, never re-typed (Welcome sky, the rest green, MESITA-5177).
 *  An unknown class falls back to Prepay's green. */
const TONE_FILL: Record<string, { bg: string; ink: string }> = {
  "bg-[#00D66F] text-neutral-950": { bg: colors.prepay, ink: colors.onPrepay },
  "bg-[#38BDF8] text-neutral-950": { bg: colors.sky, ink: colors.onSky },
  "bg-[#2DD4BF] text-neutral-950": { bg: colors.turquoise, ink: colors.onTurquoise },
};
export function toneFill(tone: string): { bg: string; ink: string } {
  return TONE_FILL[tone] ?? { bg: colors.prepay, ink: colors.onPrepay };
}

/** The web Search basemap: light land, mint parks, roads, fewer names. */
export const searchMapStyle = [
  { featureType: "landscape", elementType: "geometry", stylers: [{ color: colors.mapLand }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: colors.mapWater }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: colors.mapWaterInk }] },
  { featureType: "poi", elementType: "geometry", stylers: [{ color: colors.mapPoi }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: colors.mapWait }] },
  { featureType: "landscape.natural.landcover", elementType: "geometry", stylers: [{ color: colors.mapCover }] },
  { featureType: "road", elementType: "geometry.fill", stylers: [{ color: colors.paper }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: colors.mapRoadEdge }] },
  { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: colors.paper }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: colors.mapHighwayEdge }] },
  { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: colors.mapLabel }] },
  { featureType: "administrative", elementType: "labels.text.fill", stylers: [{ color: colors.mapArea }] },
  { featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { featureType: "road.local", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.land_parcel", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.neighborhood", stylers: [{ visibility: "off" }] },
];

// The families, the scale and the weights are the brand's one decision
// (assets/brand/brand.json `type`), GENERATED into BRAND_TYPE by sync-brand.ts.
const fontFamily = BRAND_TYPE.body.fontFamily;

/** The web's font-mono: the system's monospace face. */
export const fontMono = Platform.select({ ios: "Menlo", default: "monospace" });

/** The web's weights: font-normal, font-semibold, font-bold. No medium. */
export const weight = BRAND_TYPE.weight;

/** The web's leading classes, as a ratio: multiply by the font size. */
export const leading = { tight: 1.25, snug: 1.375, relaxed: 1.625 } as const;

/** The web's tracking classes, in em: multiply by the font size. */
export const tracking = { tight: -0.025, eyebrow: 0.14 } as const;

/** The web's text classes in use: Tailwind's text-xs to text-5xl, then the
 *  type-* roles of globals.css. Size and line height, in points. */
export const text = {
  ...BRAND_TYPE.scale,
  eyebrow: {
    ...BRAND_TYPE.scale.eyebrow,
    fontWeight: weight.semibold,
    letterSpacing: BRAND_TYPE.scale.eyebrow.fontSize * tracking.eyebrow,
    textTransform: "uppercase",
  },
} as const;

/** The roles today's screens wear, each one a web class and a weight. A
 *  screen moves to `size` and `weight` in its own wave. */
export const type = {
  hero: { fontFamily, fontSize: 32, lineHeight: 33.28, fontWeight: weight.semibold, letterSpacing: -0.64 },
  cover: { fontFamily, fontSize: 30, lineHeight: 33, fontWeight: weight.semibold, letterSpacing: -0.6 },
  title: { ...text["2xl"], fontWeight: weight.semibold },
  /** An onboarding answer as it is typed: the title's size, regular (MESITA-5299). */
  answer: { ...text["2xl"], fontWeight: weight.normal },
  heading: { ...text.lg, fontWeight: weight.semibold },
  strong: { ...text.base, fontWeight: weight.semibold },
  body: { ...text.base, fontWeight: weight.normal },
  label: { ...text.sm, fontWeight: weight.semibold },
  small: { ...text.sm, fontWeight: weight.normal },
  note: { ...text.body, fontWeight: weight.normal },
  button: { ...text.xs, fontWeight: weight.semibold },
  caption: { ...text.xs, fontWeight: weight.normal },
  tag: { ...text.label, fontWeight: weight.semibold },
  meta: { ...text.meta, fontWeight: weight.semibold },
  numeric: { ...text.base, fontWeight: weight.semibold, fontVariant: ["tabular-nums"] },
  /** Apple Calendar's icon: the weekday over the day (calendar-mark.tsx). */
  calendarWeekday: { fontFamily, fontSize: 7, lineHeight: 8, fontWeight: weight.semibold },
  calendarDay: { fontFamily, fontSize: 15, lineHeight: 16, fontWeight: weight.normal },
  code: { ...text.lg, fontWeight: weight.normal, letterSpacing: 9 },
  /** A Buy Credits tier box's two lines, tight to fit its 44px row (MESITA-5263; the web's text-sm / text-lg leading-none). */
  // The Buy Credits tier boxes, the web's text-xs over text-base (MESITA-5278).
  /** A ticket's status box: the web's text-xs semibold. */
  status: { ...text.xs, fontWeight: weight.semibold },
  /** The credit at one place, on its card (MESITA-6779). */
  cardAmount: { fontFamily, fontSize: 40, lineHeight: 44, fontWeight: weight.bold, letterSpacing: -0.8, fontVariant: ["tabular-nums"] },
  /** A ticket's one big value (MESITA-6794). */
  ticketBig: { fontFamily, fontSize: 44, lineHeight: 52, fontWeight: weight.bold, letterSpacing: -1.5, fontVariant: ["tabular-nums"] },
  /** What a ticket says under its big value, and one of its facts (MESITA-6803). */
  ticketLine: { ...text.base, lineHeight: 22, fontWeight: weight.semibold },
  ticketFact: { ...text.base, lineHeight: 22, fontWeight: weight.normal, fontVariant: ["tabular-nums"] },
  /** A Pay page's bold line (MESITA-6779): 20, 16 and 14. */
  payTitle: { ...text.xl, fontWeight: weight.bold },
  payLine: { ...text.base, lineHeight: 22, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  /** Pay Bill's amounts (MESITA-6786): You pay, and the one big amount. */
  payTotal: { fontFamily, fontSize: 36, lineHeight: 44, fontWeight: weight.bold, letterSpacing: -1, fontVariant: ["tabular-nums"] },
  payHuge: { fontFamily, fontSize: 56, lineHeight: 64, fontWeight: weight.bold, letterSpacing: -2, fontVariant: ["tabular-nums"] },
  /** The small caps over an amount and over a choice (MESITA-7096). */
  payKicker: text.eyebrow,
  /** The one header of Pay, Tickets and Reserve (Pato, MESITA-6786): its title,
   *  the place under it, the word that leaves and the clock. */
  taskTitle: { fontFamily, fontSize: 17, lineHeight: 22, fontWeight: weight.bold, letterSpacing: -0.2 },
  taskLine: { fontFamily, fontSize: 13, lineHeight: 18, fontWeight: weight.normal },
  taskAction: { fontFamily, fontSize: 15, lineHeight: 20, fontWeight: weight.normal },
  taskClock: { fontFamily, fontSize: 15, lineHeight: 20, fontWeight: weight.semibold, fontVariant: ["tabular-nums"] },
  paySmall: { ...text.sm, fontWeight: weight.bold },
  /** The Business side (MESITA-6782, the web console at phone width): the
   *  page's name on the wine band, a card's title, a settings row's value
   *  and a menu row (15), a live bid's clock and its figures. */
  bandTitle: { fontFamily, fontSize: 28, lineHeight: 33, fontWeight: weight.semibold, letterSpacing: -0.56 },
  boxTitle: { ...text.xl, fontWeight: weight.semibold, letterSpacing: -0.2 },
  rowText: { fontFamily, fontSize: 15, lineHeight: 21, fontWeight: weight.normal },
  rowStrong: { fontFamily, fontSize: 15, lineHeight: 21, fontWeight: weight.semibold },
  bidClock: { fontFamily, fontSize: 34, lineHeight: 38, fontWeight: weight.bold, letterSpacing: -0.68, fontVariant: ["tabular-nums"] },
  planPrice: { fontFamily, fontSize: 44, lineHeight: 52, fontWeight: weight.semibold, letterSpacing: -0.88, fontVariant: ["tabular-nums"] },
  bidFigure: { fontFamily, fontSize: 22, lineHeight: 28, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  /** The live bid's falling percent, one width per digit. */
  payPct: { ...text["3xl"], fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  tileLabel: { fontFamily, fontSize: 12, lineHeight: 14, fontWeight: weight.semibold },
  /** The photos' "n / m" (text-xs leading-none font-semibold): a 12pt
   *  line, so its pill is 16pt (MESITA-6373). */
  counter: { fontFamily, fontSize: 12, lineHeight: 12, fontWeight: weight.semibold, fontVariant: ["tabular-nums"] },
  /** The place screen's 13px step (MESITA-6346): the facts' and tags'
   *  outlined chips and the tab strip (bold when selected). */
  chip: { fontFamily, fontSize: 13, lineHeight: 19.5, fontWeight: weight.semibold },
  chipBold: { fontFamily, fontSize: 13, lineHeight: 19.5, fontWeight: weight.bold },
  /** The stat row's number: 16px bold on a 24px line. */
  statValue: { ...text.base, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  /** The place screen's prose (text-sm leading-relaxed) and a review's quote
   *  (text-sm leading-snug). */
  prose: { ...text.sm, lineHeight: 14 * leading.relaxed, fontWeight: weight.normal },
  quote: { ...text.sm, lineHeight: 14 * leading.snug, fontWeight: weight.normal },
  /** The one big number a card may show (PLACE_FIGURE_CLASS): 24px, one line. */
  figure: { ...text["2xl"], lineHeight: 24, fontWeight: weight.semibold, fontVariant: ["tabular-nums"] },
  /** The place screen's top bar name (PlaceDetailTitle: text-base bold
   *  tracking-tight, MESITA-6357). */
  barTitle: { ...text.base, fontWeight: weight.bold, letterSpacing: -0.4 },
  /** A card's title on the place screen (tracking-tight). */
  cardTitle: { ...text.base, fontWeight: weight.semibold, letterSpacing: -0.4 },
  /** The small caps over a Reserve/Offers value (text-[0.625rem] bold
   *  tracking-wider uppercase opacity-75, MESITA-6357). */
  tileKicker: { fontFamily, fontSize: 10, lineHeight: 14, fontWeight: weight.bold, letterSpacing: 0.5, textTransform: "uppercase", opacity: 0.75 },
  /** The Reserve/Offers box's value (text-sm font-bold). */
  rowValue: { ...text.sm, lineHeight: 14 * leading.tight, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  tileValue: { fontFamily, fontSize: 16, lineHeight: 18, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  /** The Off sheet's line (the deleted web guest app's OffTileSheet.tsx text-base leading-snug). */
  sheetBody: { ...text.base, lineHeight: 16 * leading.snug, fontWeight: weight.normal },
  /** THE H1 VOUCHER CARD (MESITA-6429, the web's vouchers.tsx): the size in
   *  capitals, the three lines (16 on 22, Pay normal with its amount bold),
   *  the Bonus square's percent (30, 24 under 380pt wide; the web's standard sizes) and word, and the
   *  rule or lock line under the lines. */
  voucherSize: { fontFamily, fontSize: 12, lineHeight: 16, fontWeight: weight.bold, letterSpacing: 12 * 0.08, textTransform: "uppercase" },
  voucherLine: { fontFamily, fontSize: 16, lineHeight: 22, fontWeight: weight.normal, fontVariant: ["tabular-nums"] },
  voucherLineBold: { fontFamily, fontSize: 16, lineHeight: 22, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  voucherPct: { fontFamily, fontSize: 30, lineHeight: 30, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  voucherPctNarrow: { fontFamily, fontSize: 24, lineHeight: 24, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  voucherBonus: { fontFamily, fontSize: 13, lineHeight: 16, fontWeight: weight.semibold },
  voucherNote: { fontFamily, fontSize: 13, lineHeight: 18, fontWeight: weight.normal },
  /** The word Mesita. */
  wordmark: { ...BRAND_TYPE.wordmark, fontSize: 30, lineHeight: 30, letterSpacing: -0.9 },
  /** The cover's wordmark: text-2xl leading-none tracking-[-0.03em]. */
  coverWordmark: { ...BRAND_TYPE.wordmark, fontSize: 24, lineHeight: 24, letterSpacing: -0.72 },
} as const;

/** The Beta tag beside the wordmark (MESITA-5739): GENERATED
 *  (assets/brand/brand.json art.betaTag), passed through so components
 *  read it from the theme. BetaTag (components/beta-tag.tsx) draws it. */
export const betaTag = BRAND_BETA_TAG;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** The corners, by Tailwind's names: rounded, rounded-sm … rounded-3xl,
 *  rounded-panel (a window), rounded-full. Every step but `base` (4px) and
 *  `full` (the universal pill) comes from WEB_RADII (design-tokens.ts). */
export const radius = { base: 4, ...WEB_RADII, full: 9999 } as const;

/** The H1 voucher card's corners (MESITA-6429, Pato: "a bit less rounded"):
 *  the card 10, its Bonus square 6, the web's rounded-[10px] / [6px]. */
export const voucherRadius = { card: 10, square: 6 } as const;

/** The web's shadow-float (a control on the map) and shadow-elev (a lifted
 *  panel). */
export const shadow = {
  float: "0 1px 2px rgba(0, 0, 0, 0.3), 0 2px 6px 2px rgba(0, 0, 0, 0.15)",
  elev: "0 25px 60px -15px rgba(0, 0, 0, 0.14)",
  /** A resting card's lift, the web's --shadow-rest (bordered tiles and
   *  grid cells, Me's hub included). */
  rest: "0 1px 2px rgba(0, 0, 0, 0.05), 0 6px 16px -10px rgba(0, 0, 0, 0.2)",
  /** Search's ring: a thin dark outline and a soft glow (the web's RING_CLASS). */
  ring: "0 0 0 1px rgba(0, 0, 0, 0.18), inset 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 6px rgba(0, 0, 0, 0.12)",
  /** Tailwind's shadow-xl: the Off sheet's card (MESITA-6373). */
  xl: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
  /** The photo counter's and dots' lift (image-carousel-chrome.tsx:
   *  shadow-[0_1px_4px_rgba(0,0,0,0.5)], MESITA-6373). */
  onPhoto: "0 1px 4px rgba(0, 0, 0, 0.5)",
  /** Tailwind's shadow-sm: Prepay's How it works art (vouchers.tsx, MESITA-6387). */
  sm: "0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px -1px rgba(0, 0, 0, 0.1)",
} as const;

/** The place screen's top bar sides (PlaceTopBar.tsx px-1.5): the chevron's
 *  24pt glyph lands on the column's 16pt edge (MESITA-6373). */
export const barSidePad = 6;

/** A pressed control shrinks a touch, as the web's active:scale-[0.98]. */
export const pressedStyle = { transform: [{ scale: 0.98 }] } as const;
/** The place screen's tiles and rows press softer (the web's active:scale-[0.99]). */
export const pressedSoft = { transform: [{ scale: 0.99 }] } as const;
/** A control that is off (the web button's disabled:opacity-60). */
export const disabledOpacity = 0.6;
/** A sold-out or dimmed offer row (the web's opacity-50, MESITA-6373). */
export const soldOutOpacity = 0.5;

/** The web's ring spinner: side and ring width per size, one turn a second. */
export const spinner = { sm: { side: 16, ring: 2 }, md: { side: 24, ring: 2 }, lg: { side: 32, ring: 3 }, turnMs: 1000 } as const;

/** An icon's stroke when the caller names none. */
export const iconStroke = 1.75;

export const motion = { fast: 150, slow: 250 } as const;

/** Dynamic Type is on, up to this. */
export const maxFontSizeMultiplier = 1.3;

/** The sign-in photo's veil: light at the top, clear over the faces, deep
 *  under the words. */
export const photoVeil = {
  colors: ["rgba(0,0,0,0.42)", "rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(0,0,0,0.72)", "rgba(0,0,0,0.9)"],
  stops: ["0%", "22%", "34%", "58%", "100%"],
} as const;

export const cardVeil = {
  colors: ["rgba(0,0,0,0.45)", "rgba(0,0,0,0)", "rgba(0,0,0,0.9)"],
  stops: ["0%", "30%", "100%"],
} as const;
