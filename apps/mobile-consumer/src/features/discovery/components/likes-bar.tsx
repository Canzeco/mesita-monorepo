import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, text, weight } from "@/theme";

import type { PlaceLikes } from "../model";

const SEX = { female: colors.faceFemale, male: colors.faceMale, other: colors.faceOther } as const;
const FACE = 24;

/** The web's HomeLikesBar (MESITA-5226): a grey bar (MESITA-5248), Reserve's height, the
 *  last likers' faces (photo, else age and sex), "+N" past three, then
 *  "like this". A label inside the card's Pressable: a tap opens the place. */
export function LikesBar({ likes }: { likes: PlaceLikes }) {
  const faces = likes.faces.slice(0, 3);
  const more = Math.max(0, likes.total - faces.length);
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
            ) : f.age != null ? (
              <View style={[styles.fill, styles.center, { backgroundColor: SEX[f.sex ?? "other"] }]}>
                <Text style={styles.age}>{f.age}</Text>
              </View>
            ) : (
              <View style={[styles.fill, { backgroundColor: colors.paper }]} />
            )}
            {f.guestClass === "vip" ? (
              <View style={styles.crown}>
                <Icon strokeWidth={2.25} name="star-filled" size={7} color={colors.onVip} />
              </View>
            ) : null}
          </View>
        ))}
        {more > 0 ? (
          <View style={[styles.face, styles.overlap, styles.more, styles.center]}>
            <Text style={styles.moreWords}>{`+${more > 99 ? 99 : more}`}</Text>
          </View>
        ) : null}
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
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.fill,
  },
  faces: { flexDirection: "row", alignItems: "center" },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    borderWidth: 2,
    borderColor: colors.fill,
    overflow: "visible",
  },
  overlap: { marginLeft: -6 },
  fill: { width: "100%", height: "100%", borderRadius: FACE / 2, overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center" },
  age: { ...text.meta, lineHeight: text.meta.fontSize, fontWeight: weight.semibold, color: colors.onInk },
  crown: {
    position: "absolute",
    left: -2,
    bottom: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.vip,
  },
  more: { minWidth: FACE, width: undefined, paddingHorizontal: 2, backgroundColor: colors.paper },
  moreWords: { ...text.meta, lineHeight: text.meta.fontSize, fontWeight: weight.semibold, color: colors.muted },
  words: { ...text.xs, fontWeight: weight.semibold, color: colors.ink, flexShrink: 1 },
});
