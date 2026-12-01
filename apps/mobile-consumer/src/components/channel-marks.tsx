import Svg, { Defs, G, LinearGradient, Path, Rect, Stop, Circle } from "react-native-svg";

import { colors } from "@/theme";

// Share's row marks (the web's channel-icons.tsx, MESITA-3867): each sits in
// the grey 36px chip every Me row wears; only the mark carries the channel's
// colour, so the rows stay quiet (Pato, MESITA-3340: "keep discrete gray
// buttons, but logos with colors"). Copy link and More are Mesita's own
// actions, in ink, drawn with the Icon component instead (link-2,
// more-horizontal).

/** WhatsApp's mark, the same path as the web's. */
export function WhatsAppChannelMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={colors.whatsappMark}>
      <Path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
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
