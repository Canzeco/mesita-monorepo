import { View } from "react-native";

import { Text } from "@/components/text";
import { betaTag as BRAND_BETA_TAG, type colors } from "@/theme";

/** The Beta tag beside the wordmark (MESITA-5739): the web's generated
 *  MesitaBetaTag on the phone. Every length is BRAND_BETA_TAG's
 *  (assets/brand/brand.json art.betaTag, generated): the word in a thin
 *  pill, its type `sizeOfWordmark` of the wordmark's size and never under
 *  `minFontSize`; pill, gap and tracking in that type size; word and pill
 *  in the wordmark's colour. Place it straight after the wordmark's Text,
 *  in a row with no gap of its own: the tag carries its gap. Decorative to
 *  a screen reader: the wordmark's group says "Mesita Beta". */
export function BetaTag({ wordmarkSize, color }: { wordmarkSize: number; color: (typeof colors)[keyof typeof colors] }) {
  const size = Math.max(wordmarkSize * BRAND_BETA_TAG.sizeOfWordmark, BRAND_BETA_TAG.minFontSize);
  const { pill } = BRAND_BETA_TAG;
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        minHeight: pill.height * size,
        marginLeft: BRAND_BETA_TAG.gap * size,
        // The stroke sits inside the side padding, as the web's border-box pill.
        paddingHorizontal: (pill.padX - pill.stroke) * size,
        borderWidth: pill.stroke * size,
        borderColor: color,
        borderRadius: 9999,
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          fontFamily: BRAND_BETA_TAG.fontFamily,
          fontWeight: BRAND_BETA_TAG.fontWeight,
          fontSize: size,
          // The line fills the pill's inside, so iOS centres the word in it;
          // a line of the font's size drew it against the pill's top (MESITA-6319).
          lineHeight: (pill.height - pill.stroke * 2) * size,
          letterSpacing: BRAND_BETA_TAG.letterSpacing * size,
          color,
        }}
      >
        {BRAND_BETA_TAG.text}
      </Text>
    </View>
  );
}
