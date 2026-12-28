import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius } from "@/theme";

import type { LoyaltyCard } from "../api";

/** A place's mark on its Loyalty Card and on Send Gift: its photo, else its
 *  first letter. Always round, as a profile picture (Pato, 2026-12-28, MESITA-8100). */
export function Mark({ card, size = 32 }: { card: Pick<LoyaltyCard, "photo" | "name">; size?: number }) {
  const box = { width: size, height: size, borderRadius: radius.full };
  if (card.photo) return <Image source={{ uri: card.photo }} style={[styles.mark, box]} contentFit="cover" />;
  return (
    <View style={[styles.mark, box]}>
      <Text role="label">{card.name.trim().charAt(0).toUpperCase() || "?"}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
