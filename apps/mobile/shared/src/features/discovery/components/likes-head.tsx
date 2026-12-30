import { Image } from "expo-image";
import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, Ellipse, G } from "react-native-svg";

import { Text } from "@/components/text";
import { likesSentence } from "@/generated/shared/lib/likes";
import { dateLocale } from "@/generated/shared/lib/money";
import { useLocale, useT } from "@/lib/i18n/useT";
import { cardGround, colors, space, text, weight } from "@/theme";

import type { PlaceLikes } from "../model";

const FACE = { big: 40, small: 34 } as const;
/** The initials' discs, in order: three soft grounds, so three faces read as three people. */
const DISCS = [cardGround.pink, cardGround.green, cardGround.blue] as const;

/**
 * Who likes a place, the top of its box (MESITA-8205; the one-line bar of
 * MESITA-5687 before it):
 *
 *   (●)(●)(AM)  Ana
 *               and 7,012 others like this
 *
 * The faces and their order are the server's answer: this never sorts or
 * filters, and the name is the first face's. A private member is never in
 * it. A face is the photo, else its initials, else the one no-photo face.
 * The sentence is the shared rule's (MESITA-5910, generated/shared/lib/likes)
 * in the guest's language, cut after the name; an answer with no lead name
 * says how many people like it. A tap opens the place, as on all the box.
 */
export function LikesHead({ likes, small = false }: { likes: PlaceLikes; small?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const faces = likes.faces.slice(0, 3);
  const sentence = likesSentence(likes, (key, vars) => t(key, vars), dateLocale(locale));
  const label = sentence ?? t("home.likes.label", { count: likes.total });
  const [name, rest] = cutAfterName(sentence, likes.lead?.name.trim() ?? "");
  const side = small ? FACE.small : FACE.big;
  const disc = { width: side, height: side, borderRadius: side / 2 };
  return (
    <View style={styles.bar} accessible accessibilityRole="image" accessibilityLabel={label} testID="home-likes">
      <View style={styles.faces}>
        {faces.map((f, i) => {
          const initials = f.initials?.trim().slice(0, 2).toUpperCase();
          return (
            <View key={i} style={[styles.face, disc, i > 0 && { marginLeft: -Math.floor(side * 0.3) }]}>
              {f.avatarUrl ? (
                <Image source={f.avatarUrl} style={styles.fill} contentFit="cover" />
              ) : initials ? (
                <View style={[styles.fill, styles.center, { backgroundColor: DISCS[i] }]} testID="like-initials">
                  <Text style={[styles.initials, small && styles.initialsSmall]}>{initials}</Text>
                </View>
              ) : (
                <NoPhotoFace />
              )}
            </View>
          );
        })}
      </View>
      <View style={styles.words}>
        {name ? <Text numberOfLines={1} style={[styles.name, small && styles.nameSmall]}>{name}</Text> : null}
        <Text numberOfLines={name ? 1 : 2} adjustsFontSizeToFit={name !== null} minimumFontScale={0.85} style={styles.rest}>{name ? rest : label}</Text>
      </View>
    </View>
  );
}

/** "Ana and 3 others like this" as "Ana" and "and 3 others like this"; in
 *  Spanish "A Ana" and "y 3 más les gusta esto". No cut when the name is
 *  missing or ends the sentence. */
function cutAfterName(sentence: string | null, name: string): [string | null, string] {
  const at = sentence && name ? sentence.indexOf(name) : -1;
  if (!sentence || at < 0) return [null, sentence ?? ""];
  const rest = sentence.slice(at + name.length).trim();
  return rest ? [sentence.slice(0, at + name.length), rest] : [null, sentence];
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
  bar: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.sm },
  faces: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  face: { borderWidth: 2, borderColor: colors.paper, backgroundColor: colors.paper, overflow: "hidden", flexShrink: 0 },
  fill: { width: "100%", height: "100%", borderRadius: FACE.big / 2, overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center" },
  initials: { ...text.body, fontWeight: weight.bold, color: colors.ink },
  initialsSmall: { ...text.xs, fontWeight: weight.bold },
  words: { flex: 1, minWidth: 0 },
  name: { ...text.xl, fontWeight: weight.bold, color: colors.ink },
  nameSmall: { ...text.lg, fontWeight: weight.bold },
  rest: { ...text.body, color: colors.muted },
});
