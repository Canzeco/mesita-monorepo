import { Image } from "expo-image";
import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, Ellipse, G } from "react-native-svg";

import { Text } from "@/components/text";
import { likesSentence } from "@/generated/shared/lib/likes";
import { dateLocale } from "@/generated/shared/lib/money";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, space, text, weight } from "@/theme";

import type { PlaceLikes } from "../model";

const FACE = 24;

/**
 * The likes bar on a Home card (MESITA-5687; the phone's MESITA-5717):
 *
 *   (●)(●)(AM)  Ana and 7,012 others like this
 *
 * No box, Reserve's height (MESITA-5332). The faces and their order are the
 * server's answer: the bar never sorts or filters, and the name is the first
 * face's. A face is the photo, else its initials in the same disc, else the
 * one no-photo face. One line: the words truncate, the faces keep their size.
 * A label inside the card's Pressable: a tap opens the place. An answer with
 * no lead name keeps the old line, "likes this" / "like this". The sentence
 * is the web's own rule (MESITA-5910, generated/shared/lib/likes) in the
 * guest's language, `home.likes.*` of the catalogs.
 */
export function LikesBar({ likes }: { likes: PlaceLikes }) {
  const t = useT();
  const locale = useLocale();
  const faces = likes.faces.slice(0, 3);
  if (faces.length === 0) return null;
  const sentence = likesSentence(likes, (key, vars) => t(key, vars), dateLocale(locale));
  return (
    <View
      style={styles.bar}
      accessible
      accessibilityRole="image"
      accessibilityLabel={sentence ?? t("home.likes.label", { count: likes.total })}
      testID="home-likes"
    >
      <View style={styles.faces}>
        {faces.map((f, i) => {
          const initials = f.initials?.trim().slice(0, 2).toUpperCase();
          return (
            <View key={i} style={[styles.face, i > 0 && styles.overlap]}>
              {f.avatarUrl ? (
                <Image source={f.avatarUrl} style={styles.fill} contentFit="cover" />
              ) : initials ? (
                <View style={[styles.fill, styles.center, styles.initialsDisc]} testID="like-initials">
                  <Text style={styles.initials}>{initials}</Text>
                </View>
              ) : (
                <NoPhotoFace />
              )}
            </View>
          );
        })}
      </View>
      <Text numberOfLines={1} style={styles.words}>
        {sentence ?? t("home.likes.noName", { count: likes.total })}
      </Text>
    </View>
  );
}

/** The web's DefaultAvatar at a face's size: no photo and no name to take
 *  initials from (or an older answer without them). Each face clips by its
 *  own id: two on one screen never share a ClipPath (MESITA-5910). */
function NoPhotoFace() {
  const clip = `like-no-photo-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs>
        <ClipPath id={clip}>
          <Circle cx="50" cy="50" r="50" />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${clip})`}>
        <Circle cx="50" cy="50" r="50" fill={colors.noPhotoField} />
        <Circle cx="50" cy="41" r="19.7" fill={colors.noPhotoFigure} />
        <Ellipse cx="50" cy="86.5" rx="34.4" ry="19.6" fill={colors.noPhotoFigure} />
      </G>
      <Circle cx="50" cy="50" r="49.5" fill="none" stroke={colors.noPhotoRing} strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  faces: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    borderWidth: 2,
    borderColor: colors.paper,
    overflow: "visible",
    flexShrink: 0,
  },
  overlap: { marginLeft: -space.sm },
  fill: { width: "100%", height: "100%", borderRadius: FACE / 2, overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center" },
  initialsDisc: { backgroundColor: colors.initialsDisc },
  initials: { ...text.meta, lineHeight: text.meta.fontSize, fontWeight: weight.semibold, color: colors.ink },
  words: { ...text.xs, fontWeight: weight.semibold, color: colors.ink, flexShrink: 1 },
});
