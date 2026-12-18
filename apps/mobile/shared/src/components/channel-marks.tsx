import { type ReactNode } from "react";
import { View } from "react-native";
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop, Circle } from "react-native-svg";

import { colors, radius } from "@/theme";

import { Icon } from "./icon";

// Share's row marks (the deleted web guest app's channel-icons.tsx, MESITA-3867): each sits in
// the grey 36px chip every Me row wears; only the mark carries the channel's
// colour, so the rows stay quiet (Pato, MESITA-3340: "keep discrete gray
// buttons, but logos with colors"). Copy link and More are Mesita's own
// actions, in ink, drawn with the Icon component instead (link-2,
// more-horizontal).

const WHATSAPP_GLYPH = "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";

/** WhatsApp's mark, the same path as the web's. */
export function WhatsAppChannelMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={colors.whatsappMark}>
      <Path d={WHATSAPP_GLYPH} />
    </Svg>
  );
}

/** Instagram's gradient outline, the web's mark. */
export function InstagramChannelMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Defs>
        <LinearGradient id="share-instagram-mark" x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor={colors.instagramMarkStart} />
          <Stop offset="0.35" stopColor={colors.instagramMarkMid1} />
          <Stop offset="0.6" stopColor={colors.instagramMarkMid2} />
          <Stop offset="1" stopColor={colors.instagramMarkEnd} />
        </LinearGradient>
      </Defs>
      <G stroke="url(#share-instagram-mark)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Rect x={2.5} y={2.5} width={19} height={19} rx={5.5} />
        <Circle cx={12} cy={12} r={4.25} />
        <Path d="M17.5 6.5h.01" />
      </G>
    </Svg>
  );
}

/** A filled speech bubble in Messages green, the web's mark. */
export function MessagesChannelMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={colors.messagesMark}>
      <Path d="M12 3C6.48 3 2 6.69 2 11.2c0 2.47 1.34 4.68 3.46 6.18L4.6 21l4.03-2.2c1.07.29 2.2.44 3.37.44 5.52 0 10-3.69 10-8.04S17.52 3 12 3Z" />
    </Svg>
  );
}

// THE PLACE SCREEN'S BRAND MARKS (MESITA-6346), the web's BrandLogos.tsx and
// lib/channel-icons.ts drawn in react-native-svg: the same paths, the same
// tiles, so the phone's place screen wears the web's marks.

const GOOGLE_G = [
  { d: "M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z", fill: colors.googleYellow },
  { d: "m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z", fill: colors.googleRed },
  { d: "M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z", fill: colors.googleGreen },
  { d: "M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z", fill: colors.googleBlue },
] as const;

/** Google's four-colour G alone (the web's GoogleMapsMark). */
export function GoogleG({ size = 16, faded = false }: { size?: number; faded?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false}>
      {GOOGLE_G.map((p, i) => <Path key={i} d={p.d} fill={faded ? colors.muted : p.fill} />)}
    </Svg>
  );
}

/** The web's GoogleLogo: the G on white inside an ink hairline. `compact`
 *  is the stat row's 24px tile, `tiny` the Reviews privacy line's 16px. */
export function GoogleTile({ tiny = false, faded = false }: { tiny?: boolean; faded?: boolean }) {
  const box = tiny ? 16 : 24;
  // Faded (no number): the G in grey, the whole tile at half, as Instagram's.
  return (
    <View style={{ width: box, height: box, borderRadius: tiny ? 4 : 8, borderWidth: 1, borderColor: colors.ink, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", opacity: faded ? 0.5 : 1 }}>
      <GoogleG size={tiny ? 12 : 18} faded={faded} />
    </View>
  );
}

const INSTAGRAM_GLYPH = { rect: { x: 2, y: 2, width: 20, height: 20, rx: 5 }, lens: "M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z", dot: "M17.5 6.5h.01" };
const FACEBOOK_GLYPH = "M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z";

/** The web's InstagramLogo compact: the 24px gradient tile, a white glyph. */
export function InstagramTile({ faded = false }: { faded?: boolean }) {
  return (
    <View style={{ width: 24, height: 24, opacity: faded ? 0.5 : 1 }}>
      <Svg width={24} height={24} viewBox="0 0 24 24" accessible={false}>
        <Defs>
          <LinearGradient id="place-instagram-tile" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={faded ? colors.muted : colors.instagramTileStart} />
            <Stop offset="0.5" stopColor={faded ? colors.muted : colors.instagramTileMid} />
            <Stop offset="1" stopColor={faded ? colors.muted : colors.instagramTileEnd} />
          </LinearGradient>
        </Defs>
        <Rect width={24} height={24} rx={8} fill="url(#place-instagram-tile)" />
        <G transform="translate(5 5) scale(0.5833)" stroke={colors.onInk} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Rect {...INSTAGRAM_GLYPH.rect} />
          <Path d={INSTAGRAM_GLYPH.lens} />
          <Path d={INSTAGRAM_GLYPH.dot} />
        </G>
      </Svg>
    </View>
  );
}

/** The web's FacebookLogo compact: the 24px #1877F2 tile, a white f. */
export function FacebookTile({ faded = false }: { faded?: boolean }) {
  return (
    <View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: faded ? colors.muted : colors.facebookMark, opacity: faded ? 0.5 : 1, alignItems: "center", justifyContent: "center" }}>
      <Svg width={14} height={14} viewBox="0 0 24 24" accessible={false}>
        <Path d={FACEBOOK_GLYPH} fill={colors.onInk} />
      </Svg>
    </View>
  );
}

/** Ask Uber's badge (the web's uber-badge.svg): black, white letters. */
export function UberBadge({ height = 16 }: { height?: number }) {
  return (
    <Svg width={(height * 32) / 20} height={height} viewBox="0 0 32 20" accessible={false}>
      <Rect width={32} height={20} rx={2.5} fill={colors.uberBadge} />
      <G transform="translate(4 -2)" fill={colors.onInk}>
        <Path d="M0 7.97v4.958c0 1.867 1.302 3.101 3 3.101.826 0 1.562-.316 2.094-.87v.736H6.27V7.97H5.082v4.888c0 1.257-.85 2.106-1.947 2.106-1.11 0-1.946-.827-1.946-2.106V7.971H0zm7.44 0v7.925h1.13v-.725c.521.532 1.257.86 2.06.86a3.006 3.006 0 0 0 3.034-3.01 3.01 3.01 0 0 0-3.033-3.024 2.86 2.86 0 0 0-2.049.861V7.971H7.439zm9.869 2.038c-1.687 0-2.965 1.37-2.965 3 0 1.72 1.334 3.01 3.066 3.01 1.053 0 1.913-.463 2.49-1.233l-.826-.611c-.43.577-.996.847-1.664.847-.973 0-1.753-.7-1.912-1.64h4.697v-.373c0-1.72-1.222-3-2.886-3zm6.295.068c-.634 0-1.098.294-1.381.758v-.713h-1.131v5.774h1.142V12.61c0-.894.544-1.47 1.291-1.47H24v-1.065h-.396zm-6.319.928c.85 0 1.564.588 1.756 1.47H15.52c.203-.882.916-1.47 1.765-1.47zm-6.732.012c1.086 0 1.98.883 1.98 2.004a1.993 1.993 0 0 1-1.98 2.001A1.989 1.989 0 0 1 8.56 13.02a1.99 1.99 0 0 1 1.992-2.004z" />
      </G>
    </Svg>
  );
}

const OPENTABLE_GLYPH = "M40.776 8.776C27.95 8.776 17.553 19.173 17.553 32S27.95 55.224 40.776 55.224 64 44.827 64 32 53.603 8.776 40.776 8.776zm0 29.03A5.76 5.76 0 0 1 34.97 32a5.76 5.76 0 0 1 5.806-5.806A5.76 5.76 0 0 1 46.582 32c0 3.105-2.7 5.806-5.806 5.806zM0 32a5.76 5.76 0 0 1 5.806-5.806A5.76 5.76 0 0 1 11.612 32a5.76 5.76 0 0 1-5.806 5.806C2.565 37.806 0 35.105 0 32";

/** OpenTable's dot-and-ring (the web's opentable.svg), in its red. */
export function OpenTableMark({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill={colors.openTable} accessible={false}>
      <Path d={OPENTABLE_GLYPH} />
    </Svg>
  );
}

const UBER_EATS_GLYPH = "M0 2.8645v4.9972c0 1.8834 1.3315 3.1297 3.0835 3.1297a2.9652 2.9652 0 0 0 2.1502-.876v.7425H6.445V2.8645H5.223v4.9339c0 1.2642-.8696 2.1198-1.9954 2.122-1.1386-.0023-1.997-.834-1.997-2.122V2.8645zm7.3625 0v7.9934h1.163v-.7318a2.9915 2.9915 0 0 0 2.1177.876c1.714.048 3.1295-1.3283 3.1295-3.0429s-1.4155-3.091-3.1295-3.0429a2.9674 2.9674 0 0 0-2.107.876V2.8645zm9.8857 2.0561c-1.6752-.0074-3.0369 1.3492-3.0356 3.0245 0 1.7366 1.3732 3.0373 3.1537 3.0373a3.123 3.123 0 0 0 2.5578-1.2438l-.8495-.6177a2.0498 2.0498 0 0 1-1.7083.8585c-.9763.0126-1.8147-.6915-1.971-1.6553h4.818v-.379c0-1.734-1.254-3.0238-2.9638-3.0245zm6.1632.0667a1.5943 1.5943 0 0 0-1.376.7657v-.7186h-1.163v5.8235h1.1741V7.5465c0-.9023.5581-1.4847 1.3268-1.4847h.4949V4.9886c-.1576.0013-.3186-.0009-.4568-.0013zm-6.2034.944a1.844 1.844 0 0 1 1.8337 1.486H15.424a1.844 1.844 0 0 1 1.784-1.486zm-6.6589.0056c1.1223-.0084 2.0365.8992 2.0364 2.0215-.0026 1.1203-.914 2.0258-2.0343 2.021a2.0151 2.0151 0 0 1-1.4159-.5987A2.0152 2.0152 0 0 1 8.55 7.9592a2.0152 2.0152 0 0 1 .5838-1.422 2.0152 2.0152 0 0 1 1.4153-.6003zM0 12.9864v7.9716h5.7222v-1.3666H1.5458v-1.971h4.0647v-1.314H1.5458v-1.9556h4.1764v-1.3644zm14.5608.4097v1.6861h-1.1519v1.338h1.1545v3.143c0 .7927.5712 1.4209 1.6005 1.4209h1.6425L17.8 19.646h-1.1412c-.3482 0-.5714-.1509-.5714-.464v-2.7683H17.8v-1.3316h-1.7062v-1.686zm-5.2974 1.5275c-1.7348-.0103-3.141 1.4035-3.1214 3.1382.0196 1.7346 1.4575 3.1163 3.1915 3.0668a2.9915 2.9915 0 0 0 1.912-.6655v.532h1.5175v-5.9129h-1.509v.5257a3.0047 3.0047 0 0 0-1.9205-.6835c-.0244-.0007-.0492-.0006-.0701-.0008zm11.771.0077c-1.5855 0-2.7002.6437-2.7002 1.8854 0 .8607.6132 1.4213 1.936 1.695l1.4478.3286c.5694.1095.7224.2585.7224.4906 0 .3701-.438.6022-1.1279.6022-.876 0-1.3774-.1907-1.5723-.8477h-1.533c.219 1.2307 1.1563 2.05 3.0484 2.05h.0022c1.752 0 2.7422-.819 2.7422-1.9534 0-.8059-.5847-1.4084-1.8089-1.6668l-1.2943-.2605c-.7511-.1358-.988-.2738-.988-.5454 0-.357.3616-.5757 1.0295-.5757.7227 0 1.2527.1925 1.406.8473h1.5175c-.0854-1.2286-.9899-2.0497-2.8273-2.0497zM9.467 16.1815c1.0092.0096 1.8188.8369 1.8067 1.8461.0014 1.0046-.8198 1.816-1.8243 1.8025-1.0075-.0048-1.8203-.8256-1.8155-1.833.0048-1.0076.8255-1.8204 1.833-1.8156z";

/** Uber Eats' wordmark (the web's ubereats-mark.svg), in its green. */
export function UberEatsMark({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={colors.uberEats} accessible={false}>
      <Path d={UBER_EATS_GLYPH} />
    </Svg>
  );
}

/** The Links card's filled brand logos (the web's channel-icons.ts
 *  instagram.svg and facebook.svg, drawn in place-detail-links.ts's
 *  #E4405F and #0866FF), not the stat row's tiles. */
export function InstagramLogo({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={colors.instagramLink} accessible={false}>
      <Path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077" />
    </Svg>
  );
}

export function FacebookLogo({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={colors.facebookLink} accessible={false}>
      <Path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z" />
    </Svg>
  );
}

// THE CONTACT PAGE'S TILES (MESITA-7404, Pato 2026-12-18: "use actual icons
// and colors in contact"): each row wears its service's own icon, a 36px tile
// in the service's colour with its white mark, as on the phone's home screen.
// Google Maps is its pin on white.

/** Google Maps' pin, its five colours. */
const MAPS_PIN = [
  { d: "M60.2 2.2C55.8.8 51 0 46.1 0 32 0 19.3 6.4 10.8 16.5l21.8 18.3L60.2 2.2z", fill: colors.mapsPinBlue },
  { d: "M10.8 16.5C4.1 24.5 0 34.9 0 46.1c0 8.7 1.7 15.7 4.6 22l28-33.3-21.8-18.3z", fill: colors.googleRed },
  { d: "M46.2 28.5c9.8 0 17.7 7.9 17.7 17.7 0 4.3-1.6 8.3-4.2 11.4 0 0 13.9-16.6 27.5-32.7-5.6-10.8-15.3-19-27-22.7L32.6 34.8c3.3-3.8 8.1-6.3 13.6-6.3", fill: colors.googleBlue },
  { d: "M46.2 63.8c-9.8 0-17.7-7.9-17.7-17.7 0-4.3 1.5-8.3 4.1-11.3l-28 33.3c4.8 10.6 12.8 19.2 21 29.9l34.1-40.5c-3.3 3.9-8.1 6.3-13.5 6.3", fill: colors.googleYellow },
  { d: "M59.1 109.2c15.4-24.1 33.3-35 33.3-63 0-7.7-1.9-14.9-5.2-21.3L25.6 98c2.6 3.4 5.3 7.3 7.9 11.3 9.4 14.5 6.8 23.1 12.8 23.1s3.4-8.7 12.8-23.2", fill: colors.googleGreen },
] as const;

function Tile({ color, outlined = false, children }: { color?: string; outlined?: boolean; children: ReactNode }) {
  return (
    <View style={{ width: 36, height: 36, borderRadius: radius.lg, backgroundColor: color, borderWidth: outlined ? 1 : 0, borderColor: colors.border, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
      {children}
    </View>
  );
}

function WhiteGlyph({ d, box = 24, size = 20 }: { d: string; box?: number; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`} accessible={false}>
      <Path d={d} fill={colors.onInk} />
    </Svg>
  );
}

export const contactTiles = {
  whatsapp: <Tile color={colors.whatsappMark}><WhiteGlyph d={WHATSAPP_GLYPH} size={22} /></Tile>,
  call: <Tile color={colors.callTile}><Icon name="phone" size={19} strokeWidth={2.25} color={colors.onInk} /></Tile>,
  instagram: (
    <Tile>
      <Svg width={36} height={36} viewBox="0 0 24 24" accessible={false}>
        <Defs>
          <LinearGradient id="contact-instagram-tile" x1="0" y1="1" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.instagramMarkStart} />
            <Stop offset="0.35" stopColor={colors.instagramMarkMid1} />
            <Stop offset="0.6" stopColor={colors.instagramMarkMid2} />
            <Stop offset="1" stopColor={colors.instagramMarkEnd} />
          </LinearGradient>
        </Defs>
        <Rect width={24} height={24} fill="url(#contact-instagram-tile)" />
        <G transform="translate(5 5) scale(0.5833)" stroke={colors.onInk} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Rect {...INSTAGRAM_GLYPH.rect} />
          <Path d={INSTAGRAM_GLYPH.lens} />
          <Path d={INSTAGRAM_GLYPH.dot} />
        </G>
      </Svg>
    </Tile>
  ),
  website: <Tile color={colors.websiteTile}><Icon name="globe" size={20} strokeWidth={2} color={colors.onInk} /></Tile>,
  facebook: <Tile color={colors.facebookMark}><WhiteGlyph d={FACEBOOK_GLYPH} /></Tile>,
  openTable: <Tile color={colors.openTable}><WhiteGlyph d={OPENTABLE_GLYPH} box={64} size={22} /></Tile>,
  uberEats: <Tile color={colors.uberEats}><WhiteGlyph d={UBER_EATS_GLYPH} size={24} /></Tile>,
  maps: (
    <Tile color={colors.paper} outlined>
      <Svg width={17} height={24} viewBox="0 0 92.4 132.4" accessible={false}>
        {MAPS_PIN.map((p) => <Path key={p.fill} d={p.d} fill={p.fill} />)}
      </Svg>
    </Tile>
  ),
} as const;
