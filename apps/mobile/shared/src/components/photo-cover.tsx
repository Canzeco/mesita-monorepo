import { Image } from "expo-image";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { BetaTag } from "@/components/beta-tag";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { cardVeil, colors, photoVeil, type as roles } from "@/theme";
import { useT } from "@/lib/i18n/useT";

const TERRACE = require("../../assets/auth/terrace.jpg");

type Veil = typeof photoVeil | typeof cardVeil;

const gradient = (veil: Veil) =>
  `linear-gradient(to bottom, ${veil.colors.map((c, i) => `${c} ${veil.stops[i]}`).join(", ")})`;

/** The terrace photo under its veil: the sign-in page and the welcome card. */
export function PhotoCover({ veil = photoVeil, children }: { veil?: Veil; children: ReactNode }) {
  return (
    <View style={styles.cover}>
      <Image source={TERRACE} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: "32%", left: "50%" }} />
      <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: gradient(veil) }]} />
      {children}
    </View>
  );
}

/** The mark, the word and its generated Beta tag (MESITA-5739); a screen
 *  reader hears "Mesita Beta". */
export function CoverWordmark() {
  const t = useT();
  return (
    <View style={styles.wordmark} accessible accessibilityLabel={t("app.label.mesitaBeta")}>
      <Icon strokeWidth={2.25} name="mark" size={28} color={colors.onPhoto} />
      <View style={styles.word}>
        <Text role="coverWordmark" tone="onPhoto">
          Mesita
        </Text>
        <BetaTag wordmarkSize={roles.coverWordmark.fontSize} color={colors.onPhoto} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, overflow: "hidden", backgroundColor: colors.photo },
  wordmark: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 8 },
  // No gap of its own: the Beta tag carries its gap to the word.
  word: { flexDirection: "row", alignItems: "center" },
});
