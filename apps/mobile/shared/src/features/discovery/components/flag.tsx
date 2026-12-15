import { StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { colors } from "@/theme";

import { type CountryId } from "../cities";
import { FLAG_SVG } from "../flag-svgs";

/** A COUNTRY'S FLAG IN A CIRCLE (MESITA-6972, Pato: "these cities each must
 *  have a country icon", the guest web's CityFlag): a drawn picture, never
 *  the emoji, with a thin ring so a white flag keeps an edge. Decoration:
 *  the name beside it says the place. */
export function Flag({ country, size = 24 }: { country: CountryId; size?: number }) {
  return (
    <View
      style={[styles.ring, { width: size, height: size, borderRadius: size / 2 }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID={`flag-${country}`}
    >
      <SvgXml xml={FLAG_SVG[country]} width={size} height={size} />
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.fill },
});
