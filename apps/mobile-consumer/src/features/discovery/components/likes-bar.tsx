import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, text, weight } from "@/theme";

import type { PlaceLikes } from "../model";

const SEX = { female: colors.faceFemale, male: colors.faceMale, other: colors.faceOther } as const;
const FACE = 24;

/** The web's HomeLikesBar (MESITA-5226): no box (MESITA-5332), Reserve's height, the
 *  last three likers' faces (photo, else age and sex), then "like this". A label inside the card's Pressable: a tap opens the place. */
export function LikesBar({ likes }: { likes: PlaceLikes }) {
  // No box, the last three, no blank face (MESITA-5332, the web's).
  const faces = likes.faces.slice(0, 3);
  if (faces.length === 0) return null;
  return (
    <View
      style={styles.bar}
      accessible
      accessibilityLabel={`Liked by ${likes.total} ${likes.total === 1 ? "person" : "people"}`}
      testID="home-likes"
    >
      <View style={styles.faces}>
        {faces.map((f, i) => (
          <View key={i} style={[styles.face, i > 0 && styles.overlap]}>
            {f.avatarUrl ? (
              <Image source={f.avatarUrl} style={styles.fill} contentFit="cover" />
            ) : (
              <View style={[styles.fill, styles.center, { backgroundColor: SEX[f.sex ?? "other"] }]}>
                {f.age != null ? <Text style={styles.age}>{f.age}</Text> : null}
              </View>
            )}
          </View>
        ))}
      </View>
      <Text numberOfLines={1} style={styles.words}>
        {likes.total === 1 ? "likes this" : "like this"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  faces: { flexDirection: "row", alignItems: "center" },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    borderWidth: 2,
    borderColor: colors.paper,
    overflow: "visible",
  },
  overlap: { marginLeft: -6 },
  fill: { width: "100%", height: "100%", borderRadius: FACE / 2, overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center" },
  age: { ...text.meta, lineHeight: text.meta.fontSize, fontWeight: weight.semibold, color: colors.onInk },
  words: { ...text.xs, fontWeight: weight.semibold, color: colors.ink, flexShrink: 1 },
});
