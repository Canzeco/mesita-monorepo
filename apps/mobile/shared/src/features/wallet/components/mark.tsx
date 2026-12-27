import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius } from "@/theme";

import type { LoyaltyCard } from "../api";

/** A place's mark on its Loyalty Card and on Send Gift: its photo, else its
 *  first letter. Round, or a soft square on the card. */
export function Mark({ card, square = false, size = 32 }: { card: Pick<LoyaltyCard, "photo" | "name">; square?: boolean; size?: number }) {
  const box = { width: size, height: size, borderRadius: square ? radius.sm : radius.full };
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
