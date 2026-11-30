import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { WEB_ADD_LABEL } from "@/features/place";
import { colors, radius, text, weight } from "@/theme";

/** The web's HomeAddPlaceRow (MESITA-5257): one slim black row between
 *  Home's batches of places; it left the Categories window (MESITA-5240).
 *  `web`: adding is paid and opens mesita.ai (MESITA-5180). */
/** `tall`: Home's between-batches card, half a place card: 4:1 (MESITA-5269, MESITA-5286). */
export function AddPlaceRow({
  web,
  onPress,
  tall = false,
}: {
  web: boolean;
  onPress: () => void;
  tall?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={web ? "link" : "button"}
      accessibilityLabel={web ? WEB_ADD_LABEL : "Add a place to Mesita"}
      onPress={onPress}
      style={tall ? styles.tall : styles.add}
      testID="home-add-place"
    >
      {({ pressed }) => (
        <>
          {tall ? (
            <View style={styles.words}>
              <Text style={styles.tallLine} numberOfLines={1}>
                Not on Mesita yet?
              </Text>
              <Text style={styles.sub} numberOfLines={2}>
                Add it, and an AI builds its profile
              </Text>
            </View>
          ) : (
            <Text style={styles.line} numberOfLines={1}>
              Not on Mesita yet?
            </Text>
          )}
          <View style={[styles.cta, pressed && styles.pressed]}>
            <Icon
              strokeWidth={2}
              name="zap"
              size={16}
              color={colors.ink}
              fill
            />
            <Text role="label">{web ? WEB_ADD_LABEL : "Add a place"}</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The web's h-14 rounded-2xl bg-foreground pl-5 pr-2.5.
  add: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingLeft: 20,
    paddingRight: 10,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
  },
  line: {
    ...text.sm,
    flexShrink: 1,
    fontWeight: weight.semibold,
    color: colors.paper,
  },
  cta: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    backgroundColor: colors.paper,
  },
  pressed: { transform: [{ scale: 0.96 }] },
  // The web's aspect-[4/1] rounded-2xl pl-5 pr-3: words left, the pill right.
  tall: {
    aspectRatio: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingLeft: 20,
    paddingRight: 12,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
  },
  words: { flexShrink: 1, gap: 2 },
  tallLine: { ...text.base, fontWeight: weight.semibold, color: colors.paper },
  sub: { ...text.sm, color: colors.paper, opacity: 0.7 },
});
