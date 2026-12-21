import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import { colors, radius } from "@/theme";

import type { PayPlace } from "../places";

export function PlacePhoto({ place, size = 48 }: { place: Pick<PayPlace, "photo">; size?: number }) {
  const box = size === 48 ? styles.photo : [styles.photo, { width: size, height: size, borderRadius: radius.full }];
  if (!place.photo) return <View style={box} />;
  return <Image source={{ uri: place.photo }} style={box} contentFit="cover" />;
}

const styles = StyleSheet.create({
  photo: { width: 48, height: 48, borderRadius: radius.full, backgroundColor: colors.fill },
});
