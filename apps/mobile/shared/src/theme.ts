import { Platform } from "react-native";

import { BRAND_BETA_TAG, BRAND_TYPE } from "@/generated/brand";
import { DS } from "@/generated/design-system";

// THE PHONE WEARS THE DESIGN SYSTEM (Rules §2, docs/design/design-system.md,
// MESITA-7505). Every value below is a token of assets/design-system/,
// generated into DS by `deno task sync-design`; nothing is typed here by hand.
// The role names stay the screens' own; each takes the token of its meaning:
// pink is the brand tint, green only vouchers and Buy Credits, blue only Bid
// Credits, purple only Gift Credits, paying is the dark capsule, and another
// company's colour lives only inside that company's mark.
const C = DS.color;

export const colors = {
  page: C.page,
  paper: C.paper,
  bar: C.bar,
  fill: C.fill,
  bone: C.fillStrong,
  cardButton: C.fill,
  credits: C.pink600,
  ink: C.ink,
  tile: C.ink,
  muted: C.muted,
  border: C.border,
  onInk: C.onDark,
  reserve: C.tint,
  danger: C.danger,
  dangerSoft: C.statusRed,
  premierGold: C.premierGold,
  premierInk: C.premierInk,
  mapLoading: C.mapPark,
  instagramVerified: C.ink,
  instagramNotVerified: C.muted,
  whatsappMark: C.markWhatsapp,
  messagesMark: C.markMessages,
  instagramMarkStart: C.markInstagramYellow,
  instagramMarkMid1: C.markInstagramOrange,
  instagramMarkMid2: C.markInstagramPink,
  instagramMarkEnd: C.markInstagramBlue,
  instagramPurple: C.markInstagramPurple,
  prepay: C.buyCredits,
  onPrepay: C.onBuyCredits,
  prepayFaded: C.buyCreditsWash,
  /** A Special voucher's card (MESITA-7727): gold, dark words, and its wash
   *  when this guest cannot buy it. Nothing else wears it. */
  special: C.specialCredits,
  onSpecial: C.onSpecialCredits,
  specialFaded: C.specialCreditsWash,
  voucherSquare: C.ink,
  voucherSquareFaded: C.muted,
  inkFifth: C.fillStrong,
  bonus60: C.buyCreditsInk,
  bonusInk: C.positive,
  bonus20: C.buyCreditsWash,
  bonusLow: C.buyCreditsWash,
  pay10: C.buyCreditsWash,
  payLow: C.buyCreditsWash,
  creditsYes: C.fill,
  onCredits: C.ink,
  pay: C.ink,
  onPay: C.onDark,
  payBill: C.ink,
  onPayBill: C.onDark,
  bid: C.bidCredits,
  onBid: C.onBidCredits,
  bidSoft: C.bidCreditsWash,
  bidSoftInk: C.bidCreditsInk,
  creditCard: C.pink600,
  creditCardSoft: C.pink100,
  bonusPill: C.buyCreditsWash,
  bonusPillInk: C.buyCreditsInk,
  onPrepaySoft: C.buyCreditsInk,
  onBidSoft: C.bidCreditsWash,
  prepayWash: C.buyCreditsWash,
  prepayInk: C.buyCreditsInk,
  prepayInkSoft: C.buyCreditsInk,
  bidWash: C.bidCreditsWash,
  bidInk: C.bidCreditsInk,
  bidInkSoft: C.bidCreditsInk,
  giftWash: C.giftCreditsWash,
  giftInk: C.giftCreditsInk,
  giftInkSoft: C.giftCreditsInk,
  bidDeep: C.bidCredits,
  billWash: C.pink100,
  billInkSoft: C.pink700,
  onBidWash: C.bidCreditsWash,
  onBidRest: C.onDarkMuted,
  onInkWash: C.pink950,
  ringRest: C.border,
  offInk: C.muted,
  offerBox: C.ink,
  meHero: C.ink,
  meHeroAvatar: C.pink950,
  meReferrals: C.pink600,
  meReferralsSoft: C.pink100,
  menuMesita: C.pink600,
  paperGlass: C.bar,
  mapGlass: C.bar,
  addGlass: C.bar,
  buttonGrey: C.fill,
  /** The Button's kinds (MESITA-7507): main pink with dark words, tinted,
   *  plain pink words. Paying, Buy and Bid wear pay, prepay and bid. */
  buttonMain: C.tint,
  onButtonMain: C.onTint,
  buttonTinted: C.tintSoft,
  onButtonTinted: C.tintSoftText,
  buttonPlain: C.tintText,
  inkRing: C.faint,
  inkTenth: C.fill,
  greenTint: C.buyCreditsWash,
  priceLine: C.separator,
  onInkSoft: C.onDarkMuted,
  onInkLine: C.muted,
  percentBox: C.ink,
  onPremier: C.premierInk,
  scoreScrim: C.scrim,
  createPage: C.pink50,
  createAi: C.pink50,
  createAiInk: C.pink700,
  createSeen: C.fill,
  createSeenInk: C.ink,
  createClaim: C.fill,
  createClaimInk: C.ink,
  price: C.positive,
  closed: C.danger,
  distance: C.muted,
  // A card's price tier (MESITA-7673): the place's signs dark, the rest faint.
  priceSign: C.ink,
  priceSignOff: C.faint,
  star: C.star,
  premier: C.premierGold,
  ad: C.muted,
  googleYellow: C.markGoogleYellow,
  googleRed: C.markGoogleRed,
  googleGreen: C.markGoogleGreen,
  googleBlue: C.markGoogleBlue,
  googleCalendarInk: C.markGoogleMaps,
  googleBlueDeep: C.markGoogleCalendarBlue,
  googleGreenDeep: C.markGoogleCalendarGreen,
  outlookFront: C.markOutlook,
  outlookBlue: C.markOutlookBlue,
  outlookSky: C.markOutlookSky,
  outlookDeep: C.markOutlookDeep,
  outlookNight: C.markOutlookNight,
  visa: C.markVisa,
  mastercardRed: C.markMastercardRed,
  mastercardYellow: C.markMastercardYellow,
  mastercardOrange: C.markMastercardOrange,
  amex: C.markAmex,
  signUp: C.pink600,
  photo: C.ink,
  onPhoto: C.onDark,
  onPhotoSoft: C.onDarkMuted,
  onPhotoFaint: C.onDarkMuted,
  onPhotoFill: C.scrim,
  onPhotoBorder: C.onDarkMuted,
  onboard: C.pink600,
  onPhotoLine: C.onDarkMuted,
  onPhotoPlaceholder: C.onDarkMuted,
  onPhotoTint: C.pink500,
  onboardError: C.pink950,
  onInkTrack: C.onDarkMuted,
  dim: C.dim,
  business: C.ink,
  onBusiness: C.onDark,
  switchOn: C.tint,
  switchOff: C.switchOff,
  stripe: C.markStripe,
  stripeSoft: C.fill,
  freshRow: C.tintSoft,
  /** SettingsGroup (MESITA-7516): the row's icon square, its icon, the faint chevron. */
  rowSquare: C.tintSoft,
  onRowSquare: C.tintSoftText,
  rowEnd: C.faint,
  cardChip: C.tintSoft,
  cardChipInk: C.tintSoftText,
  voucherSoft: C.buyCreditsWash,
  menuScrim: C.dim,
  scrim: C.scrim,
  photoWash: C.bar,
  photoShade: C.dim,
  photoShadeLow: C.dim,
  inkSoft: C.fill,
  faceFemale: C.pink600,
  faceMale: C.ink,
  faceOther: C.muted,
  noPhotoField: C.border,
  noPhotoFigure: C.paper,
  noPhotoRing: C.border,
  initialsDisc: C.fill,
  brand: C.pink500,
  lensPill: C.pink50,
  lensPillInk: C.pink700,
  cardGradientStart: C.pink500,
  cardGradientEnd: C.pink950,
  giftWineStart: C.giftCreditsInk,
  giftWineEnd: C.ink,
  giftRibbonStart: C.giftCreditsWash,
  giftRibbonEnd: C.giftCreditsWash,
  giftBow: C.giftCreditsWash,
  giftBowStroke: C.giftCreditsInk,
  mesitaOne: C.tint,
  wait: C.statusAmberInk,
  good: C.positive,
  referralsAccent: C.pink600,
  referralsBand: C.pink50,
  referralsBandInk: C.pink700,
  referralsBandFigure: C.pink700,
  howPlum: C.pink950,
  onHowPlum: C.onDark,
  onHowPlumSoft: C.onDarkMuted,
  howTileMuted: C.muted,
  statusGreen: C.statusGreen,
  statusGreenInk: C.statusGreenInk,
  statusAmber: C.statusAmber,
  statusAmberInk: C.statusAmberInk,
  statusBlue: C.statusBlue,
  statusBlueInk: C.statusBlueInk,
  statusRed: C.statusRed,
  statusRedInk: C.statusRedInk,
  statusGrey: C.statusGrey,
  statusGreyInk: C.statusGreyInk,
  testBanner: C.statusAmber,
  testBannerInk: C.statusAmberInk,
  mapPin: C.mapPin,
  mapOffer: C.mapPinOffer,
  mapSelected: C.mapPinSelected,
  mapYou: C.mapYou,
  mapWait: C.mapPark,
  mapLand: C.mapLand,
  mapWater: C.mapWater,
  mapWaterInk: C.mapWaterLabel,
  mapPoi: C.mapPoi,
  mapCover: C.mapCover,
  mapRoadEdge: C.mapRoadEdge,
  mapHighwayEdge: C.mapHighwayEdge,
  mapLabel: C.mapLabel,
  mapArea: C.mapAreaLabel,
  /** The search ring over the map: no fill, the map shows through. */
  mapRing: "transparent",
  mapLabelOn: C.mapPin,
  mapLabelOff: C.mapPinLabelOff,
  tabActive: C.tintText,
  instagramMark: C.markInstagram,
  facebookMark: C.markFacebook,
  callTile: C.markMessages,
  websiteTile: C.ink,
  mapsPinBlue: C.markGoogleMaps,
  instagramTileStart: C.markInstagramPurple,
  instagramTileMid: C.markInstagramPink,
  instagramTileEnd: C.markInstagramOrange,
  zone: C.tint,
  emerald: C.positive,
  placeGreen: C.positive,
  placeRed: C.danger,
  placeStar: C.star,
  website: C.tintText,
  /** The NavBar's Back and its one action (MESITA-7513). */
  navTint: C.tintText,
  instagramLink: C.markInstagram,
  facebookLink: C.markFacebook,
  openTable: C.markOpentable,
  uberEats: C.markUberEats,
  uberBadge: C.ink,
  counterScrim: C.scrim,
  dotOff: C.onDarkMuted,
  starOn: C.markGoogleYellow,
  starOff: C.fillStrong,
  popularBar: C.ink,
  fillSoft: C.fill,
  action: C.ink,
  wine: C.pink950,
  wineWash: C.pink50,
  wineSoft: C.pink100,
  onWineSoft: C.pink100,
  onWineWash: C.pink700,
  onWineDanger: C.statusRed,
  /** The header's sub-page bar (the web's SubPageBar, MESITA-7676): its
   *  track is the band a little lighter; Activity's period is the tint with
   *  dark words, the one control there that must be seen. */
  subPageTrack: "rgba(255, 255, 255, 0.12)",
  periodPill: C.tint,
  onPeriodPill: C.onTint,
  hairline: C.separator,
  clockTrack: C.fillStrong,
  menuGround: C.ink,
  menuRow: C.pink950,
  menuCard: C.pink950,
  menuPill: C.pink950,
  menuLine: C.muted,
  onMenuSoft: C.onDarkMuted,
} as const;

export type Palette = { readonly [K in keyof typeof colors]: string };

/** THE BUSINESS SIDE'S COLOURS (MESITA-6782): the guest app's, with the web
 *  console's paper, warm greys, ink and wine over them. Business files import
 *  this as `colors`; the shared components read it from `usePalette()`
 *  (components/palette.tsx), so a guest screen never changes. */
export const businessColors: Palette = {
  ...colors,
  action: colors.wine,
  business: colors.wine,
  switchOn: colors.wine,
  freshRow: colors.wineSoft,
  cardChip: colors.wineWash,
  cardChipInk: colors.wine,
  buttonMain: colors.wine,
  onButtonMain: C.onDark,
  buttonTinted: colors.wineWash,
  onButtonTinted: colors.onWineWash,
  buttonPlain: colors.wine,
};

/** The same, inside the wine header band (the web's `.business-header`): an
 *  outlined pill there is a white line and white words on the wine. */
export const bandColors: Palette = {
  ...businessColors,
  page: colors.wine,
  paper: "transparent",
  fill: colors.onWineWash,
  ink: C.onDark,
  muted: colors.onWineSoft,
  border: C.onDark,
  danger: colors.onWineDanger,
  buttonMain: C.onDark,
  onButtonMain: colors.wine,
  buttonTinted: colors.onWineWash,
  onButtonTinted: C.onDark,
  buttonPlain: C.onDark,
};

/** The place screen's five action tiles and the Reserve/Offers/Credits
 *  rows: the system's button height. */
export const tileHeight = DS.space.sizeButton;

/** The generated VOUCHER_TONE's web classes as fills: a voucher's colour is
 *  read from there, never re-typed (green for a Standard voucher, gold for a
 *  Special one, MESITA-7727). `faded` is the same card when it cannot be
 *  bought. An unknown class falls back to Prepay's green. */
const TONE_FILL: Record<string, { bg: string; ink: string; faded: string }> = {
  "bg-[#00D66F] text-neutral-950": { bg: colors.prepay, ink: colors.onPrepay, faded: colors.prepayFaded },
  "bg-ds-special-credits text-ds-on-special-credits": { bg: colors.special, ink: colors.onSpecial, faded: colors.specialFaded },
};
export function toneFill(tone: string): { bg: string; ink: string; faded: string } {
  return TONE_FILL[tone] ?? { bg: colors.prepay, ink: colors.onPrepay, faded: colors.prepayFaded };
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

// Type: the system's styles (DS.type), weights 400, 600, 700. The system font
// where the phone has one (iOS), Inter where it has none.
const fontFamily = Platform.select({ ios: "System", default: BRAND_TYPE.body.fontFamily });

export const fontMono = Platform.select({ ios: "Menlo", default: "monospace" });

export const weight = BRAND_TYPE.weight;

export const leading = { tight: 1.25, snug: 1.375, relaxed: 1.625 } as const;

export const tracking = { tight: -0.025, eyebrow: 0.02 } as const;

/** One system style, in the phone's family. */
function ds<K extends keyof typeof DS.type>(style: K) {
  const { fontWeight: _w, ...size } = DS.type[style];
  return { fontFamily, ...size };
}

/** The old scale's step names, each on the system style nearest it. */
export const text = {
  meta: ds("caption2"),
  label: ds("caption2"),
  eyebrow: {
    ...ds("eyebrow"),
    fontWeight: weight.semibold,
    textTransform: "uppercase",
  },
  body: ds("footnote"),
  xs: ds("caption1"),
  sm: ds("subhead"),
  base: ds("callout"),
  lg: ds("body"),
  xl: ds("title3"),
  "2xl": ds("title2"),
  "3xl": ds("title1"),
  "4xl": ds("largeTitle"),
  "5xl": ds("moneyLarge"),
} as const;

const tabular = { fontVariant: ["tabular-nums"] } as const;

export const type = {
  hero: { ...ds("largeTitle"), fontWeight: weight.bold },
  cover: { ...ds("title1"), fontWeight: weight.bold },
  title: { ...text["2xl"], fontWeight: weight.bold },
  answer: { ...text["2xl"], fontWeight: weight.normal },
  heading: { ...ds("headline"), fontWeight: weight.semibold },
  strong: { ...text.base, fontWeight: weight.semibold },
  body: { ...text.base, fontWeight: weight.normal },
  label: { ...text.sm, fontWeight: weight.semibold },
  small: { ...text.sm, fontWeight: weight.normal },
  note: { ...text.body, fontWeight: weight.normal },
  button: { ...text.xs, fontWeight: weight.semibold },
  caption: { ...text.xs, fontWeight: weight.normal },
  tag: { ...text.label, fontWeight: weight.semibold },
  meta: { ...text.meta, fontWeight: weight.semibold },
  numeric: { ...text.base, fontWeight: weight.semibold, ...tabular },
  code: { ...ds("body"), fontWeight: weight.normal, letterSpacing: 9 },
  status: { ...text.xs, fontWeight: weight.semibold },
  cardAmount: { ...ds("moneyLarge"), fontWeight: weight.bold, ...tabular },
  ticketBig: { ...ds("moneyLarge"), fontWeight: weight.bold, ...tabular },
  ticketLine: { ...ds("headline"), fontWeight: weight.semibold },
  ticketFact: { ...ds("body"), fontWeight: weight.normal, ...tabular },
  payTitle: { ...ds("title3"), fontWeight: weight.bold },
  payLine: { ...ds("moneyLine"), fontWeight: weight.semibold, ...tabular },
  payTotal: { ...ds("moneyLarge"), fontWeight: weight.bold, ...tabular },
  payHuge: { ...ds("moneyHuge"), fontWeight: weight.bold, ...tabular },
  payKicker: text.eyebrow,
  taskTitle: { ...ds("headline"), fontWeight: weight.semibold },
  taskLine: { ...ds("footnote"), fontWeight: weight.normal },
  taskAction: { ...ds("body"), fontWeight: weight.normal },
  taskClock: { ...ds("subhead"), fontWeight: weight.semibold, ...tabular },
  paySmall: { ...text.sm, fontWeight: weight.bold },
  bandTitle: { ...ds("title1"), fontWeight: weight.bold },
  boxTitle: { ...ds("title3"), fontWeight: weight.semibold },
  rowText: { ...ds("subhead"), fontWeight: weight.normal },
  rowStrong: { ...ds("subhead"), fontWeight: weight.semibold },
  bidClock: { ...ds("largeTitle"), fontWeight: weight.bold, ...tabular },
  planPrice: { ...ds("moneyLarge"), fontWeight: weight.bold, ...tabular },
  bidFigure: { ...ds("title2"), fontWeight: weight.bold, ...tabular },
  payPct: { ...ds("moneyTitle"), fontWeight: weight.bold, ...tabular },
  tileLabel: { ...ds("caption1"), fontWeight: weight.semibold },
  counter: { ...ds("caption1"), fontWeight: weight.semibold, ...tabular },
  chip: { ...ds("footnote"), fontWeight: weight.semibold },
  chipBold: { ...ds("footnote"), fontWeight: weight.bold },
  statValue: { ...text.base, fontWeight: weight.bold, ...tabular },
  prose: { ...ds("subhead"), fontWeight: weight.normal },
  quote: { ...ds("subhead"), fontWeight: weight.normal },
  figure: { ...ds("title2"), fontWeight: weight.semibold, ...tabular },
  barTitle: { ...ds("headline"), fontWeight: weight.bold },
  cardTitle: { ...ds("headline"), fontWeight: weight.semibold },
  tileKicker: { ...ds("caption2"), fontWeight: weight.bold, textTransform: "uppercase", opacity: DS.opacity.pressed },
  rowValue: { ...ds("subhead"), fontWeight: weight.bold, ...tabular },
  tileValue: { ...ds("callout"), fontWeight: weight.bold, ...tabular },
  sheetBody: { ...ds("callout"), fontWeight: weight.normal },
  voucherSize: { ...ds("caption1"), fontWeight: weight.bold, textTransform: "uppercase" },
  voucherLine: { ...ds("body"), fontWeight: weight.normal, ...tabular },
  voucherLineBold: { ...ds("body"), fontWeight: weight.semibold, ...tabular },
  voucherPct: { ...ds("moneyTitle"), fontWeight: weight.bold, ...tabular },
  voucherPctNarrow: { ...ds("title2"), fontWeight: weight.bold, ...tabular },
  voucherBonus: { ...ds("footnote"), fontWeight: weight.semibold },
  voucherNote: { ...ds("footnote"), fontWeight: weight.normal },
  wordmark: { ...BRAND_TYPE.wordmark, ...DS.type.wordmark },
  coverWordmark: { ...BRAND_TYPE.wordmark, ...DS.type.wordmark },
} as const;

export const betaTag = BRAND_BETA_TAG;

export const space = { xs: DS.space.xs, sm: DS.space.sm, md: DS.space.md, lg: DS.space.lg, xl: DS.space["2xl"], xxl: DS.space["3xl"], card: DS.space.xl } as const;

/** The old step names, each on the system's corner nearest it: 6, 8, 12, 16, 22 and the capsule. */
export const radius = {
  base: DS.radius.xs,
  sm: DS.radius.sm,
  md: DS.radius.md,
  lg: DS.radius.lg,
  xl: DS.radius.lg,
  "2xl": DS.radius.xl,
  "3xl": DS.radius.xl,
  panel: DS.radius.xl,
  full: DS.radius.full,
} as const;

/** The voucher card's corners (the system's VoucherCard, MESITA-7520): the card 16, its Bonus square 12. */
export const voucherRadius = { card: DS.radius.lg, square: DS.radius.md } as const;

/** The old names on the system's three shadows: card, float, segment. */
export const shadow = {
  float: DS.shadow.float,
  elev: DS.shadow.float,
  rest: DS.shadow.card,
  ring: DS.shadow.card,
  xl: DS.shadow.float,
  onPhoto: DS.shadow.card,
  sm: DS.shadow.card,
  /** A segmented control's lit segment; a switch's knob. */
  segment: DS.shadow.segment,
} as const;

/** The place screen's top bar sides. */
export const barSidePad = DS.space.sm;

/** A pressed control shrinks a touch, as the web's active:scale-[0.98]. */
export const pressedStyle = { transform: [{ scale: 0.98 }] } as const;
/** The place screen's tiles and rows press softer (the web's active:scale-[0.99]). */
export const pressedSoft = { transform: [{ scale: 0.99 }] } as const;
/** A pressed button dims (the system's opacity-pressed, MESITA-7507). */
export const pressedOpacity = DS.opacity.pressed;
/** The Button's heights: 50, and 30 for the small one in a row. */
export const buttonHeight = { main: DS.space.sizeButton, small: DS.space.sizeButtonSmall } as const;
/** A control that is off. */
export const disabledOpacity = DS.opacity.disabled;
/** A sold-out or dimmed offer row: the system's off. */
export const soldOutOpacity = DS.opacity.disabled;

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
  colors: [C.dim, "transparent", "transparent", C.scrim, C.scrim],
  stops: ["0%", "22%", "34%", "58%", "100%"],
} as const;

export const cardVeil = {
  colors: [C.dim, "transparent", C.scrim],
  stops: ["0%", "30%", "100%"],
} as const;

/** The Toast's capsule (the system's Toast, MESITA-7525): at least a row tall, 20 at the sides. */
export const toastBox = { minHeight: DS.space.sizeRow, side: DS.space.xl } as const;
